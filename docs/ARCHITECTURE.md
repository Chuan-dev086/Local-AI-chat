# Local AI Chat 架构与运行风险

本文以当前代码为准，描述模块边界、数据模型、Chat/Project 工作区、数据流、RAG 与本地运维方式。运行环境要求 Node.js >= 22.12。

## 1. 系统组件

```mermaid
graph TD
  Browser[React 19 + MUI] -->|REST / NDJSON| App[backend/app.js]
  App --> Routes[routes/]
  Routes --> Services[services/ollamaService.js]
  Routes --> Models[Mongoose Session / Message / Document]
  Routes --> Rag[rag-pipeline.js]
  Rag --> Ollama[Ollama]
  Rag --> Qdrant[Qdrant 127.0.0.1:6333]
  Models --> Mongo[MongoDB 27017]
```

### 后端模块

- `backend/server.js`：进程级异常处理、MongoDB 连接、HOST 警告和端口启动。
- `backend/app.js`：Express 实例、中间件注册，以及 `/api` 路由装配。
- `backend/config/env.js`：环境变量和运行常量。
- `backend/middleware/`：CORS、Multer 上传校验、错误处理中间件。
- `backend/services/ollamaService.js`：模型列表、标题、Embedding 和流式对话请求。
- `backend/routes/`：模型、会话、RAG 文档、聊天路由。
- `backend/rag-pipeline.js`：PDF/Markdown/TXT/CSV 文本提取、清洗、切块、Embedding 和 Qdrant 写入。
- `backend/models/`：`Session`、`Message` 与项目文件元数据 `Document`。

### 前端模块

- `frontend/src/App.jsx`：顶层 Hook 组合、弹窗状态和布局装配。
- `frontend/src/hooks/`：会话、聊天流、设置、RAG 文档和自定义提示管理。
- `frontend/src/components/ChatWorkspace.jsx`：聊天布局及 Project 的 Instructions / Files 面板。
- `frontend/src/components/MessageBubble.jsx`：消息渲染及可展开的 RAG 引用片段预览。
- `frontend/src/api/chatApi.js`：HTTP、NDJSON 解析、上下文截断和错误处理。

## 2. 数据模型

- `Session` 以 `id` 作为会话标识，包含标题、模式、模型、系统提示和置顶状态。
- `Session.type` 取值为 `chat` 或 `project`，默认 `chat`；历史记录读取时也会把缺失字段按 `chat` 处理，兼容旧数据。
- `Session.systemInstruction` 保存 Project 专属指令，服务端接收时要求为字符串并截断到 4000 字符；聊天请求再次限制后将非空指令放在基础 system 提示之前。
- `Message` 通过 `sessionId` 关联所属会话，持久化消息、图片及经边界校验的 `ragSources` 元数据。
- `Document` 保存 `source`、显示名称、切片数和 `sessionId`，用于管理某个会话工作区的文件元数据；向量正文与索引仍存于 Qdrant。

## 3. Chat 与 Project 工作区隔离

普通 Chat 和 Project 共用聊天及模型服务，但向量检索和文件操作按工作区隔离：

- 普通 Chat 使用全局知识库。RAG 查询过滤掉带有 `projectSessionId` 的项目向量，因此不会读到 Project 文件。
- Project 是独立会话容器。其 RAG 查询强制按当前 `sessionId` 对应的 `projectSessionId` 过滤；上传、列出和删除 `/api/rag/*` 文件时也要求或使用当前 `sessionId`，不能通过同名文件访问其他项目的向量。
- Project 指令由服务端从 Session 读取并注入每次聊天的顶部 system 消息；Project 的 Files 面板管理其上传文件。
- 当前一个 Project 对应一个会话容器。Project 内多个子会话或 `Recents` 列表尚未启用。
- 删除 Project 时，服务端先删除其 Qdrant 项目向量；若该步失败则返回错误并保留 Mongo 记录。成功后删除 Session、关联 Message 和 Document 元数据，并再次按 `sessionId` 清理向量。此流程有失败保护，但 Mongo 多文档删除与 Qdrant 操作并非跨库事务。

```mermaid
flowchart LR
  Chat[普通 Chat] --> Global[全局 Qdrant 向量]
  Project[Project 会话] -->|sessionId 过滤| Scoped[该 Project 的 Qdrant 向量]
  Project --> Instruction[systemInstruction 注入 system 消息]
  Project --> Files[Document 元数据 + 文件管理]
  Delete[删除 Project] --> VectorCleanup[先清理项目向量]
  VectorCleanup --> MongoCleanup[再删除 Session / Message / Document]
```

## 4. 聊天与流式数据

1. `useChatStream` 创建 assistant 占位消息并调用 `streamChat`。
2. `POST /api/chat` 校验请求，加载 Project 指令；必要时执行 Vision 模型路由或 RAG 检索。
3. `temperature`、`top_p`、`num_ctx` 由前端模型参数设置传递，服务端仅接受有限数值：temperature 为 0–2，top_p 为大于 0 至 1，num_ctx 为 512–32768 的整数；非法或缺失值回退到默认值。规范化选项与 `num_predict`、`num_batch` 一同传给 Ollama。
4. Ollama 内容被封装为 NDJSON。RAG 命中时，在正文帧前发送来源元数据帧，例如：

```json
{"ragSources":[{"source":"report.pdf","displayName":"report.pdf","chunkCount":3,"maxScore":0.85,"chunks":[{"score":0.85,"text":"匹配切片的预览文本"}]}],"done":false}
```

5. 引用元数据最多保留 20 个来源，每个来源最多 3 个切片预览；服务端校验切片文本并截断到 600 字符，同时限制分数边界。前端可点击来源摘要打开预览并切换来源。
6. 前端逐帧更新消息，完成或中止后通过 `PUT /api/sessions/:id/messages` 持久化内容和 `ragSources`。
7. 流式 Markdown 稳定化只影响临时渲染文本，不修改数据库中的原始回答。

## 5. RAG 数据流

### 上传与文档管理

`POST /api/rag/upload` 使用 Multer 限制单文件大小和数量，允许 `.pdf`、`.md`、`.markdown`、`.txt`、`.csv`。上传入口只存在于 Project 工作区的 Files 面板；普通 Chat 前端不提供上传，仅检索既有全局向量。Project 上传要求有效的 Project `sessionId`；文件经过提取和切块后嵌入并写入 Qdrant，向量 payload 带有来源及会话/项目范围字段，Document 模型记录项目文件元数据。PDF 校验 `%PDF-` 魔数；文本文件以 UTF-8 读取并检查空内容与字符上限。

- `GET /api/rag/documents?sessionId=...`：按 `sessionId` 分页读取 Qdrant payload 并聚合切片数。
- `DELETE /api/rag/documents`：按 source 与项目范围精确删除向量，并删除匹配的 Document 元数据。
- 历史 `uploads/...` source 保留原值用于删除，同时使用 basename 作为显示名。

### 检索

启用 `useRag` 后，后端先调用 Embedding 和 Qdrant。普通 Chat 仅检索全局向量，Project 仅检索当前项目向量。检索或 Embedding 失败在流响应头发送前返回 HTTP 502，不静默降级；客户端断连通过 `AbortController` 中止上游请求。命中来源和有界预览通过 `ragSources` 元数据帧传给前端，并持久化在 assistant 消息中。

## 6. Windows 本地开发运维

仓库提供 `start-ai-chat.bat` / `stop-ai-chat.bat` 双击入口，分别调用 `scripts/start-all.ps1` / `scripts/stop-all.ps1`。

- 启动脚本检查 Docker CLI 和 Docker Engine；存在 `docker-compose.yml` 时运行 `docker compose up -d` 并等待 Qdrant `127.0.0.1:6333/collections` 可访问。
- 检查 Ollama `/api/tags`；不可用时尝试从 PATH 启动 `ollama serve` 并等待健康响应。
- 检查 MongoDB 本机 27017 端口；如有已停止的 `MongoDB` Windows 服务则尝试启动，再等待端口可用。
- 启动后端并轮询 `/api/health`，启动 Vite 前端并轮询 `http://localhost:5173/`；若端口被其他服务占用且健康检查不匹配则停止启动流程。
- 停止脚本只结束可识别为当前仓库的后端及前端监听进程；Docker 服务使用 `docker compose stop`，保留持久化数据。它不会停止 Ollama 或 MongoDB，以免影响其他本地应用。

## 7. 已确认的风险

1. **MongoDB 图片文档大小**：图片以 Base64 存入 `Message.imageBase64`，高分辨率图片仍可能触及 MongoDB 16 MiB BSON 限制。
2. **手动开放网络时无鉴权**：默认 `HOST=127.0.0.1`；若改为非环回地址，API 仍是单用户信任模型，没有登录或 API key。
3. **会话列表聚合开销**：`GET /api/sessions` 使用 `$lookup` 一次性载入消息，数据量增长后需要分页或投影优化。
4. **向量维度固定**：Qdrant 集合创建仍固定为 768 维，切换 Embedding 模型前需重建集合。
5. **跨库删除不是事务**：MongoDB 与 Qdrant 没有共同事务；Project 删除先执行带失败保护的向量清理，再删除 Mongo 文档，但进程故障仍可能留下孤立数据。

## 8. 工程验证

前后端均使用 Node 原生 `node:test`。当前测试覆盖文本切块、文件名处理、RAG 502、文档聚合/删除、项目范围过滤、指令长度、引用切片边界、聊天参数边界、NDJSON 分片解码、上下文截断和流式 Markdown 稳定化；测试不连接真实 MongoDB、Qdrant 或 Ollama。
