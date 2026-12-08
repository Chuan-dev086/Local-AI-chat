import axios from "axios";
import {
  DEFAULT_MODELS,
  EMBEDDING_MODEL,
  OLLAMA_TIMEOUT_MS,
  OLLAMA_URL,
  TITLE_TIMEOUT_MS,
} from "../config/env.js";

export function fetchOllamaTags() {
  return axios.get(`${OLLAMA_URL}/api/tags`, { timeout: 5000 });
}

// Abort the title request after TITLE_TIMEOUT_MS so a hanging Ollama cannot block the caller.
export async function generateTitle(prompt, timeoutMs = TITLE_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await axios.post(
      `${OLLAMA_URL}/api/generate`,
      {
        model: DEFAULT_MODELS.chat,
        prompt,
        stream: false,
        options: {
          num_predict: 20,
          temperature: 0.3,
        },
      },
      { signal: controller.signal },
    );
  } finally {
    clearTimeout(timer);
  }
}

export function createEmbedding(prompt, signal) {
  return axios.post(
    `${OLLAMA_URL}/api/embeddings`,
    { model: EMBEDDING_MODEL, prompt },
    { timeout: 30000, signal },
  );
}

export function createChatStream({ model, messages, options }, signal) {
  return axios.post(
    `${OLLAMA_URL}/api/chat`,
    { model, messages, stream: true, options },
    {
      responseType: "stream",
      timeout: OLLAMA_TIMEOUT_MS,
      signal,
      validateStatus: () => true,
    },
  );
}
