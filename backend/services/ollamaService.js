import axios from "axios";
import {
  DEFAULT_MODELS,
  EMBEDDING_MODEL,
  OLLAMA_TIMEOUT_MS,
  OLLAMA_URL,
} from "../config/env.js";

export function fetchOllamaTags() {
  return axios.get(`${OLLAMA_URL}/api/tags`, { timeout: 5000 });
}

export function generateTitle(prompt) {
  return axios.post(`${OLLAMA_URL}/api/generate`, {
    model: DEFAULT_MODELS.chat,
    prompt,
    stream: false,
    options: {
      num_predict: 20,
      temperature: 0.3,
    },
  });
}

export function createEmbedding(prompt, signal) {
  return axios.post(
    `${OLLAMA_URL}/api/embeddings`,
    { model: EMBEDDING_MODEL, prompt },
    { timeout: OLLAMA_TIMEOUT_MS, signal },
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
