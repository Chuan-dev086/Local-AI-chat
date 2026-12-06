import "dotenv/config";

export const HOST = process.env.HOST || "127.0.0.1";
export const PORT = Number(process.env.PORT) || 5000;
export const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434";
export const QDRANT_URL = "http://localhost:6333";
export const EMBEDDING_MODEL = "nomic-embed-text";
export const COLLECTION_NAME = "my_knowledge_base";
export const RAG_TOP_K = Number(process.env.RAG_TOP_K) || 5;
export const RAG_TEMPERATURE = Number(process.env.RAG_TEMPERATURE) || 0.1;
export const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB) || 20;
export const MAX_PDF_CHARS = Number(process.env.MAX_PDF_CHARS) || 2000000;
export const MAX_IMAGE_BYTES = Number(process.env.MAX_IMAGE_BYTES) || 5 * 1024 * 1024;
export const MAX_MESSAGES_PER_SESSION =
  Number(process.env.MAX_MESSAGES_PER_SESSION) || 2000;
export const MAX_MESSAGE_CONTENT_LENGTH =
  Number(process.env.MAX_MESSAGE_CONTENT_LENGTH) || 200000;
export const CORS_ORIGINS = (
  process.env.CORS_ORIGINS || "http://localhost:5173,http://127.0.0.1:5173"
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
export const DEFAULT_MODELS = {
  chat: process.env.DEFAULT_CHAT_MODEL || "llama3.2:3b",
  code: process.env.DEFAULT_CODE_MODEL || "qwen3:4b-instruct-2507-q4_K_M",
};
export const MAX_CONTEXT_MESSAGES = Number(process.env.MAX_CONTEXT_MESSAGES) || 10;
export const MAX_OUTPUT_TOKENS = Number(process.env.MAX_OUTPUT_TOKENS) || 1024;
export const NUM_CTX = Number(process.env.NUM_CTX) || 8192;
export const NUM_BATCH = Number(process.env.NUM_BATCH) || 128;
export const MAX_SYSTEM_PROMPT_LENGTH =
  Number(process.env.MAX_SYSTEM_PROMPT_LENGTH) || 8000;
export const OLLAMA_TIMEOUT_MS = Number(process.env.OLLAMA_TIMEOUT_MS) || 300000;
