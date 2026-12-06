import express from "express";
import { OLLAMA_URL } from "../config/env.js";
import { fetchOllamaTags } from "../services/ollamaService.js";

const router = express.Router();

router.get("/health", (req, res) => {
  res.json({
    status: "ok",
    ollama: OLLAMA_URL,
  });
});


router.get("/models", async (req, res) => {
  try {
    const response = await fetchOllamaTags();

    const models = (response.data?.models || [])
      .map((m) => m?.name)
      .filter((name) => typeof name === "string" && name.length > 0)
      .sort();

    res.json({ models });
  } catch (error) {
    console.error("[Models] failed to fetch:", error.message);
    res.status(502).json({
      error: "Failed to fetch model list from Ollama.",
    });
  }
});

export default router;
