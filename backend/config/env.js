import "dotenv/config";

// Parse a numeric env var. Unset, empty or non-numeric values use the fallback,
// while valid falsy values such as 0 are preserved.
export function numberEnv(name, fallback) {
  const raw = process.env[name]?.trim() ?? "";
  if (raw === "") return fallback;
  const value = Number(raw);
  return Number.isNaN(value) ? fallback : value;
}

export const HOST = process.env.HOST || "127.0.0.1";
export const PORT = numberEnv("PORT", 5000);
export const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434";
export const QDRANT_URL = process.env.QDRANT_URL || "http://localhost:6333";
export const EMBEDDING_MODEL = process.env.EMBEDDING_MODEL || "nomic-embed-text";
export const COLLECTION_NAME = "my_knowledge_base";
export const RAG_TOP_K = numberEnv("RAG_TOP_K", 5);
export const RAG_TEMPERATURE = numberEnv("RAG_TEMPERATURE", 0.1);
export const MAX_UPLOAD_MB = numberEnv("MAX_UPLOAD_MB", 20);
export const MAX_PDF_CHARS = numberEnv("MAX_PDF_CHARS", 2000000);
export const MAX_IMAGE_BYTES = numberEnv("MAX_IMAGE_BYTES", 5 * 1024 * 1024);
export const MAX_MESSAGES_PER_SESSION =
  numberEnv("MAX_MESSAGES_PER_SESSION", 2000);
export const MAX_MESSAGE_CONTENT_LENGTH =
  numberEnv("MAX_MESSAGE_CONTENT_LENGTH", 200000);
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
export const MAX_CONTEXT_MESSAGES = numberEnv("MAX_CONTEXT_MESSAGES", 10);
export const MAX_OUTPUT_TOKENS = numberEnv("MAX_OUTPUT_TOKENS", 1024);
export const NUM_CTX = numberEnv("NUM_CTX", 8192);
export const NUM_BATCH = numberEnv("NUM_BATCH", 128);
export const MAX_SYSTEM_PROMPT_LENGTH =
  numberEnv("MAX_SYSTEM_PROMPT_LENGTH", 8000);
export const OLLAMA_TIMEOUT_MS = numberEnv("OLLAMA_TIMEOUT_MS", 300000);
export const TITLE_TIMEOUT_MS = numberEnv("TITLE_TIMEOUT_MS", 15000);
