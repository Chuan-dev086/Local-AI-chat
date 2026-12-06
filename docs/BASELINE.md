# Local AI Chat 启动基线与功能验收

本文档记录当前启动顺序、服务就绪判定和 Phase 2 核心验收项。

## 1. 启动顺序

MongoDB → Ollama → Qdrant → backend Express → frontend Vite。

### MongoDB

```powershell
net start MongoDB
mongosh --eval "db.adminCommand('ping')"
```

预期返回 `{ ok: 1 }`，默认端口 `27017`。

### Ollama

```bash
ollama serve
ollama list
```

需要聊天模型、`nomic-embed-text`，以及可选 Vision 模型。默认地址为 `http://localhost:11434`。

### Qdrant

```bash
docker compose up -d qdrant
```

Qdrant 端口仅绑定本机回环地址：`127.0.0.1:6333:6333` 和 `127.0.0.1:6334:6334`。可访问 `http://localhost:6333/dashboard` 检查服务。

### 后端

```bash
cd backend
npm install
npm run dev
```

启动日志应显示：

```text
[Database] Connected to MongoDB successfully.
Server running at http://127.0.0.1:5000
Ollama URL: http://localhost:11434
```

健康检查：`curl http://127.0.0.1:5000/api/health`。

### 前端

```bash
cd frontend
npm install
npm run dev
```

访问 `http://localhost:5173`，确认会话列表和聊天界面正常加载。

## 2. 核心功能验收表

| 功能 | 操作 | 预期 |
|---|---|---|
| 普通聊天 | 发送一条消息 | Ollama NDJSON 逐帧显示，首轮自动生成标题 |
| 停止生成 | 生成中点击 Stop 或按 Esc | 已生成内容保留，请求中止且无崩溃 |
| 编辑/重发 | 编辑历史 user 消息并保存 | 后续上下文截断并重新生成 |
| 会话管理 | 新建、重命名、置顶、删除、搜索 | 列表排序和持久化正确 |
| 多格式上传 | 上传 PDF、Markdown、TXT、CSV | 通过类型/大小校验，成功切块并写入 Qdrant |
| 文档管理 | 打开 Knowledge Base，查看并删除文档 | 按 source 聚合 chunk 数，删除对应全部向量 |
| RAG 回答 | 开启 RAG 后提问已入库内容 | 命中时显示来源文件和引用切片数量 |
| RAG 失败 | 暂停 Ollama 或 Qdrant 后提问 | 返回明确 HTTP 502，不静默降级 |
| 流式 Markdown | 生成未闭合代码围栏或加粗 | 流式期间布局稳定，结束后内容保持原文 |
| Vision | 上传 PNG/JPEG 并提问 | 图片预览正常，自动路由视觉模型 |
| 自动化测试 | 分别运行 `npm test` | backend/frontend Node 原生测试全部通过 |

## 3. 当前仍存风险

详见 [docs/ARCHITECTURE.md](ARCHITECTURE.md#4-已确认的仍存风险)。当前已知项：

1. 高分辨率 Base64 图片可能触及 MongoDB 16 MiB BSON 限制。
2. 将 `HOST` 改为非回环地址后，API 仍无鉴权。
3. 全量会话 `$lookup` 随消息增长可能产生性能压力。
4. Qdrant 集合向量维度固定为 768。
5. RAG 携带完整文本附件时可能稀释检索语义。
6. 离线 fallback 可能产生孤立消息。

已修复并不再列为风险：MongoDB URI 日志泄露、Qdrant 非回环暴露、上传缺少大小/MIME 校验、临时路径 source、RAG 静默降级、Embedding 缺少超时/中止、NDJSON 解析错误静默跳过和 fetch 未校验 `response.ok`。
