# Local AI Chat 架构与运行风险

本文档以当前源码为准，描述模块边界、数据流、RAG 功能和仍需关注的风险。

## 1. 系统组件

```mermaid
graph TD
  Browser[React 19 + MUI] -->|REST / NDJSON| App[backend/app.js]
  App --> Routes[routes/]
  Routes --> Services[services/ollamaService.js]
  Routes --> Models[Mongoose Session / Message]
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

### 前端模块

- `frontend/src/App.jsx`：顶层 Hook 组合、弹窗状态和布局装配。
- `frontend/src/hooks/`：`useSessions`、`useChatStream`、`useAppSettings`、`useRagDocuments`。
- `frontend/src/components/ChatWorkspace.jsx`：聊天布局、滚动、拖拽和快捷键。
- `frontend/src/components/KnowledgeBaseDialog.jsx`：知识库文档列表、删除和上传入口。
- `frontend/src/utils/streamingMarkdown.js`：流式期间临时补全未闭合 Markdown 语法；历史/完成消息仍渲染原文。
- `frontend/src/api/chatApi.js`：HTTP、NDJSON 解析、上下文截断和错误处理。

## 2. 聊天与流式数据流

1. `useChatStream` 创建 assistant 占位消息并调用 `streamChat`。
2. `POST /api/chat` 校验请求，必要时执行 Vision 路由或 RAG 检索。
3. Ollama 内容被封装为 NDJSON：`{ content, done }`。
4. RAG 命中时，在正文帧前发送可选元数据帧：

```json
{"ragSources":[{"source":"report.pdf","displayName":"report.pdf","chunkCount":3,"maxScore":0.85}],"totalChunks":3,"done":false}
```

5. 前端逐帧更新消息，完成或中止后通过 `PUT /api/sessions/:id/messages` 持久化内容和 `ragSources`。
6. 流式 Markdown 稳定化只影响临时渲染文本，不修改数据库中的原始回答。

## 3. RAG 数据流

### 上传入库

`POST /api/rag/upload` 使用 Multer 限制单文件大小和数量，并允许 `.pdf`、`.md`、`.markdown`、`.txt`、`.csv`。PDF 必须通过 `%PDF-` 魔数校验；文本文件按 UTF-8 读取、移除 BOM，并执行空内容与最大字符数检查。所有格式统一切块、调用 `nomic-embed-text`、写入 `my_knowledge_base`，且 `payload.source` 使用真实原始文件名。

### 文档管理

- `GET /api/rag/documents`：Qdrant 分页读取 payload，按 source 聚合 chunk 数量。
- `DELETE /api/rag/documents`：按 source 精确删除全部向量切片。
- 历史 `uploads/...` source 保留原值用于删除，同时使用 basename 作为显示名。

### 检索

启用 `useRag` 后，后端先调用 Embedding 和 Qdrant。检索或 Embedding 失败在流响应头发送前返回 HTTP 502，不静默降级；客户端断连会通过 `AbortController` 中止上游请求。命中来源通过 `ragSources` 元数据帧传给前端，并显示在 assistant 气泡底部。

## 4. 已确认的仍存风险

1. **MongoDB 图片文档大小**：图片以 Base64 存入 `Message.imageBase64`，高分辨率图片仍可能触及 MongoDB 16 MiB BSON 限制。
2. **手动开放网络时无鉴权**：默认 `HOST=127.0.0.1`；若改为非回环地址，API 仍是单用户信任模型，没有登录或 API key。
3. **会话列表聚合开销**：`GET /api/sessions` 使用 `$lookup` 一次性载入消息，数据量增长后需要分页或投影优化。
4. **向量维度固定**：Qdrant 集合创建仍固定为 768 维，切换 Embedding 模型前需要重建集合。
5. **RAG 文本附件语义污染**：开启 RAG 并附带完整文本文件时，文件正文仍可能稀释用户问题的检索语义。
6. **离线会话孤立消息**：离线 fallback 会话恢复联网后，消息同步仍缺少数据库外键级联约束。

## 5. 工程验证

前后端均使用 Node 原生 `node:test`。当前测试覆盖文本切块、文件名处理、RAG 502、文档聚合/删除、`ragSources` 边界、NDJSON 分片解码、上下文截断和流式 Markdown 稳定化；测试不连接真实 MongoDB、Qdrant 或 Ollama。
