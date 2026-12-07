# 💬 Local AI Chat

A fully local, private AI chatbot. Built with **React 19 + Vite**, **Node.js + Express 5**, **MongoDB**, **Qdrant**, and **Ollama**. Your conversations, embeddings, and model inference never leave your machine.

<p>
  <img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white" alt="React">
  <img src="https://img.shields.io/badge/Node.js-Express_5-339933?logo=nodedotjs&logoColor=white" alt="Node.js">
  <img src="https://img.shields.io/badge/MongoDB-Mongoose-47A248?logo=mongodb&logoColor=white" alt="MongoDB">
  <img src="https://img.shields.io/badge/Vector_DB-Qdrant-red?logo=qdrant&logoColor=white" alt="Qdrant">
  <img src="https://img.shields.io/badge/Inference-Ollama-black" alt="Ollama">
</p>

No OpenAI, Gemini, or Claude API keys. No external cloud database. Everything runs on your local hardware.

---

## 📑 Table of Contents

- [Features](#-features)
- [Architecture](#architecture)
- [Tech Stack](#tech-stack)
- [Getting Started](#-getting-started)
- [Configuration](#️-configuration)
- [Keyboard Shortcuts](#️-keyboard-shortcuts)
- [Troubleshooting](#-troubleshooting)
- [Known Limitations](#️-known-limitations)
- [Privacy](#-privacy--local-first)
- [Roadmap](#️-roadmap)
- [License](#-license)

---

## ✨ Features

### 💬 Chat & Generation

- **Real-time streaming**: Responses appear progressively as they are generated. Streamed text is parsed line by line from NDJSON, so long or multi-byte (e.g. Chinese) output is handled correctly.
- **Smart Context Truncation**: Automatically calculates character limits to prevent exceeding the model's context window. It uses a sliding window approach (~8000 characters) and strictly enforces user/assistant role alternation to prevent backend errors.
- **Stop generation**: Abort a response with the Stop button or `Esc`. Text generated so far is kept.
- **Regenerate & resend**: Re-run the last reply or resend any earlier message in one click.
- **Message editing**: Edit a previous message and get a fresh response. Attached files are kept when editing.
- **Clear error reporting**: Model not found, Ollama not running, or a connection interrupted mid-response are shown in the chat instead of failing silently.
- **Auto-Generate Chat Titles**: First message provides an instant 12-character fallback title; upon completion of the first turn, backend `/api/generate-title` summarizes a concise 3-5 word title via LLM.

### 📚 Knowledge Base & RAG

- **Multi-format ingestion (Project workspace only)**: Upload PDF, Markdown, TXT, or CSV documents from a Project's Files panel. PDF uses `pdf-parse`; text formats use native UTF-8 reading, then all documents are chunked and embedded with `nomic-embed-text` into Qdrant. Plain Chat has no upload entry and only retrieves the existing global vector set.
- **Knowledge base management**: View documents and chunk counts, then delete all vectors for a selected source.
- **RAG-Augmented Q&A**: Toggle `useRag` to retrieve document context. Successful retrieval sends `ragSources` metadata through NDJSON, displays a source badge below the assistant response, and persists it with the message.
- **Visual citation previews**: Open cited sources from an assistant response to inspect bounded matching text slices and scores.
- **Claude-style Project workspaces**: Each Project has its own Instructions and Files area, with project-only RAG retrieval and document management. Each Project currently uses one conversation container; a multi-conversation Recents list is not available yet.
- **Generation parameter tuning**: Adjust `temperature`, `top_p`, and `num_ctx`; the server validates the values before forwarding them to Ollama.

### ⭐ Custom Prompt Management

- **Global Templates**: Create, edit, and delete personalized System Prompt templates directly from the UI.
- **Strict Deduplication**: Prevents saving templates with duplicate names or identical content.
- **Inline UX**: Save a newly written system prompt as a template with one click right from the chat config dialog.

### 🤖 Local Model Management & Vision

- **Per-session model selection**: Pick any installed Ollama model for each chat. The list is read from your local Ollama instance.
- **Automatic fallback**: If a chat's model is no longer installed, it switches to the default model for that mode and notifies you.
- **Image Routing (Vision)**: Drag and drop or upload images (PNG/JPEG) with base64 previews. The backend automatically detects image data and routes requests away from text-only models to vision models (`qwen2.5vl:3b` or `llava`).
- **Two modes**: _General Chat_ and _Programming Assistant_, each with its own default model.

### 🎨 UI / UX

- **Minimal layout**: Collapsible sidebar, centered chat column, and floating action buttons.
- **Syntax highlighting**: Code blocks with high-contrast themes (Night Owl) and one-click copy.
- **Math rendering**: LaTeX formulas and Big-O notation, e.g. `$O(n \log n)$`.
- **Dark & light mode**: Switch themes at any time.
- **Smart auto-scroll & Jump to bottom**: Follows new output while near the bottom; shows a floating scroll-to-bottom button when scrolled up (>300px).

### 🗂️ Workspace & Storage

- **MongoDB Persistence**: Chats and messages are securely stored in a local MongoDB database (`sessions` and `messages` collections), resolving browser storage capacity limits.
- **Session Pinning**: Pin frequently used or critical chats to the top of the sidebar with one click.
- **Session search**: Fast global search across chat titles (`Ctrl/Cmd + K`).
- **Markdown export**: Download any conversation as a `.md` file.

---

<a id="architecture"></a>

## 🏗️ Architecture

```text
┌────────────────────────────────────────────────────────┐
│                     React Frontend                     │
│  • App.jsx + ChatWorkspace + MessageList               │
│  • Hooks: sessions, chat stream, settings, RAG docs    │
│  • API Client + streamingMarkdown utility              │
│  • Markdown, KaTeX & Syntax Highlighting               │
└───────────────────────────┬────────────────────────────┘
                            │  HTTP REST / NDJSON stream
                            ▼
┌────────────────────────────────────────────────────────┐
│                   Node.js + Express 5                  │
│  • app.js + config/middleware/services/routes           │
│  • Request validation & Vision model auto-routing       │
│  • Multi-format RAG pipeline & document management      │
│  • Mongoose ODM models (Session, Message)              │
└──────────────┬────────────────────┬────────────────────┘
               │                    │
        Mongoose ODM         Axios REST / Stream
               ▼                    ▼
     ┌──────────────────┐  ┌──────────────────┐
     │     MongoDB      │  │      Ollama      │
     │  (Port 27017)    │  │   (Port 11434)   │
     │  • sessions      │  │  • Chat (/api/chat)│
     │  • messages      │  │  • Embedding     │
     └──────────────────┘  └────────┬─────────┘
                                    │
                       Vector query │ Embeddings
                                    ▼
                           ┌──────────────────┐
                           │      Qdrant      │
                           │   (Port 6333)    │
                           │  Vector DB (RAG) │
                           └──────────────────┘
```

---

<a id="tech-stack"></a>

## 🛠️ Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, Vite, Material UI (MUI), react-markdown, remark-gfm, remark-math, rehype-katex, react-syntax-highlighter |
| **Backend** | Node.js, Express.js (v5), MongoDB, Mongoose, Multer, `pdf-parse`, `@qdrant/js-client-rest`, Axios, CORS |
| **Vector DB** | Qdrant (local vector database via Docker Compose) |
| **Inference** | Ollama (local LLM inference & embeddings) |

---

## 🚀 Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (Node >= 22.12)
- [MongoDB](https://www.mongodb.com/try/download/community) (running locally on port `27017` by default)
- [Ollama](https://ollama.com/)
- [Docker & Docker Compose](https://www.docker.com/) (for running Qdrant vector database)

### 1. Install Ollama & MongoDB

Download Ollama from [ollama.com](https://ollama.com/), and ensure your local MongoDB service is running.

### 2. Pull local models

```bash
# General chat model
ollama pull llama3.2:3b

# Programming assistant & RAG Q&A model
ollama pull qwen3:4b-instruct-2507-q4_K_M

# Embedding model for RAG knowledge base
ollama pull nomic-embed-text

# (Optional) Vision model for image attachments
ollama pull qwen2.5vl:3b
```

### 3. Start Qdrant Vector Database

Start the local Qdrant vector database service using Docker Compose:

```bash
docker compose up -d qdrant
```

Verify that Qdrant is running by visiting `http://localhost:6333/dashboard` in your browser.

### 4. Configure & Start the backend

```bash
cd backend
npm install
npm run dev
```

The server runs at **http://127.0.0.1:5000** and connects to MongoDB.

### 5. Start the frontend

Open a new terminal:

```bash
cd frontend
npm install
npm run dev
```

Then open **http://localhost:5173** in your browser.

#### Windows one-click startup and stop

On Windows, double-click `start-ai-chat.bat` to check/start Docker and Qdrant, Ollama, MongoDB, the backend, and the frontend, then open the app. Double-click `stop-ai-chat.bat` to stop this project's frontend/backend and Docker Compose services safely; stored data is preserved, and Ollama and MongoDB remain running for other local apps.

---

## ⚙️ Configuration

### Backend (`backend/.env`)

| Variable | Default (Code) | Description |
| :--- | :--- | :--- |
| `HOST` | `127.0.0.1` | Host address the backend binds to (defaults to `127.0.0.1` to avoid exposing the unauthenticated service to LAN) |
| `PORT` | `5000` | Port the backend listens on |
| `MONGODB_URI` | `mongodb://localhost:27017/local_ai_chat` | Connection URI for the MongoDB database |
| `OLLAMA_URL` | `http://localhost:11434` | Base URL of your local Ollama server |
| `DEFAULT_CHAT_MODEL` | `llama3.2:3b` | Default model used in General Chat mode |
| `DEFAULT_CODE_MODEL` | `qwen3:4b-instruct-2507-q4_K_M` | Default model used in Programming Assistant mode |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated frontend origins allowed to access the API |
| `MAX_CONTEXT_MESSAGES` | `10` | Maximum history messages sent to Ollama (*Note: `.env.example` pre-fills `6`, but code fallback is `10`*) |
| `MAX_OUTPUT_TOKENS` | `1024` | Maximum generation tokens (*Note: `.env.example` pre-fills `2048`, but code fallback is `1024`*) |
| `NUM_CTX` | `8192` | Maximum context window tokens configured for Ollama |
| `NUM_BATCH` | `128` | Token batch size for Ollama inference |
| `MAX_SYSTEM_PROMPT_LENGTH` | `8000` | Maximum character length allowed for custom system prompts |
| `OLLAMA_TIMEOUT_MS` | `300000` | Timeout in milliseconds for an Ollama generation stream (5 minutes) |

---

## 🩺 Troubleshooting

| Symptom | Likely cause and fix |
| :--- | :--- |
| "无法连接到后端服务" | The backend is not running. Start it with `npm run dev` in `backend/`. |
| "Failed to connect to MongoDB" | MongoDB is not running. Start your local MongoDB service (port 27017). |
| "Failed to communicate with Ollama" | Ollama is not running. Start the Ollama app or run `ollama serve`. |
| "Failed to communicate with Qdrant" | Qdrant container is not running. Run `docker compose up -d qdrant`. |
| `model "..." not found` | The model is not installed. Run `ollama pull <model>`. |

---

## ⚠️ Known Limitations

*(For detailed architectural analysis and code-verified defect items, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#51-确认的缺陷与风险))*

- **Single User & Local Trust**: The backend binds to `127.0.0.1` by default, so it is reachable only from the local machine. To allow LAN access, set `HOST` to a non-loopback address; the API has no authentication, so do this only on a trusted network and with appropriate network protections.
- **Large Image Attachments**: Images uploaded as raw base64 are directly stored in `Message.imageBase64`, which risks hitting MongoDB's 16MiB document limit for high-resolution images.
- **Network Trust Model**: The default backend host is `127.0.0.1`; changing it to a non-loopback address exposes an unauthenticated API.
- **Context Window**: Handled by frontend sliding-window truncation (~8000 characters), but extremely long prompts will drop older messages.

---

## 🔐 Privacy & Local First

This project is built entirely around local inference and local storage.

- ❌ No OpenAI, Gemini, or Claude API keys required
- ❌ No external cloud database
- ❌ No telemetry or data sent to third parties
- ✅ Conversations and vectors are stored securely on your local hardware (MongoDB + Qdrant + Ollama)

---

## 🗺️ Roadmap

- [x] **RAG (Basic)**: PDF/Markdown/TXT/CSV upload, text extraction, chunking, embedding (`nomic-embed-text`), Qdrant vector storage, and `useRag` context injection
- [x] **Knowledge Base Management**: View and delete indexed documents, with persisted RAG source badges
- [x] **Visual Citation Previews**: Inspect bounded matching text slices and scores from cited sources
- [x] **Project Workspace Isolation**: Separate Chat's global knowledge base from Project-scoped files, retrieval, and instructions
- [ ] **Project Recents**: Support multiple conversation sessions within each Project
- [ ] **RAG (Advanced)**: Re-index documents and multi-collection management
- [x] **Generation Parameter Tuning**: Configure `temperature`, `top_p`, and `num_ctx` with server-side validation
- [x] **Windows One-click Startup and Stop**: Batch entry points orchestrate local dependencies and safely stop project processes
- [x] **Streaming Markdown Stability**: Temporary completion of unfinished fences, inline code, and bold markers during streaming
- [x] **Native Automated Tests**: Node `node:test` coverage for backend boundaries and frontend streaming utilities
- [x] **Session Pinning**: Pin important chats to the top of the sidebar
- [ ] **Session Tags & Folders**: Organize chats with custom tags and category folders
- [ ] **Auto-retry**: Automatically retry requests if the Ollama stream unexpectedly disconnects
- [ ] **PWA support**: Install as a standalone desktop app
- [ ] **Voice I/O**: Speech input and text-to-speech output

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).
