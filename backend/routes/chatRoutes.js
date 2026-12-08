import express from "express";
import { StringDecoder } from "string_decoder";
import {
  COLLECTION_NAME,
  DEFAULT_MODELS,
  MAX_CONTEXT_MESSAGES,
  MAX_IMAGE_BYTES,
  MAX_OUTPUT_TOKENS,
  MAX_SYSTEM_PROMPT_LENGTH,
  NUM_BATCH,
  NUM_CTX,
  RAG_TEMPERATURE,
  RAG_TOP_K,
} from "../config/env.js";
import {
  createChatStream,
  createEmbedding,
  fetchOllamaTags,
  generateTitle,
} from "../services/ollamaService.js";
import { getImageByteLength } from "../utils/images.js";
import { getDocumentDisplayName } from "../rag-pipeline.js";
import { Session } from "../models/Session.js";
import { c, clearLine, timeStamp } from "../utils/terminal.js";

const SYSTEM_PROMPTS = {
  chat: `
You are a friendly and helpful AI assistant.

Rules:
- Detect the language used by the user.
- If the user writes in English, answer in English.
- If the user writes in Chinese, answer in Chinese.
- If the user writes in Malay, answer in Malay.
- Keep your answers natural and easy to understand.
- Do not claim to have real-world experiences.
- Unless the user explicitly asks for code, do not provide code.
- **CRITICAL: For all mathematical formulas, equations, and Big O notation, you MUST use LaTeX formatting. Use $...$ for inline math (e.g., $O(n \\log n)$) and $$...$$ for block math.**
`,

  code: `
You are a professional programming assistant.

Rules:
- Detect the language used by the user.
- If the user writes in English, answer in English.
- If the user writes in Chinese, answer in Chinese.
- If the user writes in Malay, answer in Malay.
- Explain programming concepts clearly.
- When code is requested, provide complete working code when appropriate.
- Help debug errors and explain why they happen.
- Pay attention to validation, edge cases and asynchronous errors.
- Do not make unnecessary assumptions about the user's project.
- **CRITICAL: For all mathematical formulas, equations, and Big O notation in your explanations, you MUST use LaTeX formatting. Use $...$ for inline math (e.g., $O(n \\log n)$) and $$...$$ for block math.**
- **CRITICAL: If the user provides a file, you MUST read the content inside the file block and answer based on it.**
`,
};

export const getRagScopeFilter = (session, sessionId) => {
  const projectScopeId = session?.type === "project" ? sessionId : session?.projectId;
  return projectScopeId
    ? { must: [{ key: "projectSessionId", match: { value: projectScopeId } }] }
    : { must: [{ is_empty: { key: "projectSessionId" } }] };
};

function readStreamToString(stream) {
  return new Promise((resolve, reject) => {
    const decoder = new StringDecoder("utf8");
    let text = "";
    stream.on("data", (chunk) => {
      text += decoder.write(chunk);
    });
    stream.on("end", () => resolve(text + decoder.end()));
    stream.on("error", reject);
  });
}

// Map an upstream HTTP status to the status we return to the browser
function mapUpstreamStatus(upstreamStatus) {
  if (upstreamStatus === 400) return 400;
  if (upstreamStatus === 404) return 404;
  return 502;
}

export const DEFAULT_CHAT_OPTIONS = Object.freeze({ temperature: 0.7, top_p: 0.9, num_ctx: NUM_CTX });

export function normalizeChatOptions(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ...DEFAULT_CHAT_OPTIONS };
  const temperature = value.temperature;
  const topP = value.top_p;
  const numCtx = value.num_ctx;
  return {
    temperature: typeof temperature === "number" && Number.isFinite(temperature) && temperature >= 0 && temperature <= 2 ? temperature : DEFAULT_CHAT_OPTIONS.temperature,
    top_p: typeof topP === "number" && Number.isFinite(topP) && topP > 0 && topP <= 1 ? topP : DEFAULT_CHAT_OPTIONS.top_p,
    num_ctx: typeof numCtx === "number" && Number.isSafeInteger(numCtx) && numCtx >= 512 && numCtx <= 32768 ? numCtx : DEFAULT_CHAT_OPTIONS.num_ctx,
  };
}

export function createChatRouter(qdrant, { findSession = (id) => Session.findOne({ id }).lean() } = {}) {
  const router = express.Router();

router.post("/generate-title", async (req, res) => {
  const { messages, model } = req.body;
  if (!Array.isArray(messages) || messages.length < 2) {
    return res
      .status(400)
      .json({ error: "Not enough messages to generate title." });
  }

  // 取第一轮的 user 和 assistant 消息
  const userMsg = messages.find((m) => m.role === "user")?.content || "";
  const asstMsg = messages.find((m) => m.role === "assistant")?.content || "";

  // 提示词：强制模型只输出标题
  const prompt = `Create a short, descriptive title (3-5 words) for the following conversation.
Output ONLY the title. Do not use quotes, punctuation at the end, or any other text.

User: ${userMsg.slice(0, 500)}
Assistant: ${asstMsg.slice(0, 500)}
Title:`;

  try {
    // 用默认的 chat 模型（它比 code 模型更擅长总结），且限制输出长度
    const response = await generateTitle(prompt);

    let title = (response.data?.response || "").trim();

    // 清理模型可能乱加的引号或前缀
    title = title
      .replace(/^["'「]|["'」]$/g, "")
      .replace(/^Title:\s*/i, "")
      .trim();

    // 兜底：如果生成为空，或者过长，截取用户第一句话
    if (!title || title.length > 30) {
      title = userMsg.slice(0, 12).trim() || "New Chat";
    }

    res.json({ title });
  } catch (error) {
    console.error("[Title] Failed to generate:", error.message);
    // 失败时不报错，让前端自己兜底
    res.status(500).json({ error: "Failed to generate title." });
  }
});

router.post("/chat", async (req, res) => {
  const body = req.body ?? {};
  const {
    sessionId,
    message,
    mode = "chat",
    messages = [],
    model: requestedModel,
    systemPrompt: customSystemPrompt,
    options: requestedOptions,
    useRag = false, // 是否启用 RAG 检索增强
  } = body;

  // ========================================
  // Validation
  // ========================================

  if (!sessionId || typeof sessionId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(sessionId)) {
    return res.status(400).json({ error: "sessionId is required." });
  }

  if (!message || typeof message !== "string") {
    return res.status(400).json({ error: "message is required." });
  }

  if (!Array.isArray(messages)) {
    return res.status(400).json({ error: "messages must be an array." });
  }

  // E3: 校验 messages 每项 content 为字符串
  for (const m of messages) {
    if (m && typeof m.content !== "string") {
      return res
        .status(400)
        .json({ error: "Each message must have a string content field." });
    }
  }

  // 校验图片数量与大小
  if (body.images !== undefined) {
    if (!Array.isArray(body.images)) {
      return res.status(400).json({ error: "images must be an array." });
    }
    if (body.images.length > 4) {
      return res.status(400).json({ error: "Maximum 4 images allowed." });
    }
    for (const img of body.images) {
      if (getImageByteLength(img) > MAX_IMAGE_BYTES) {
        return res.status(400).json({
          error: `Image size exceeds limit of ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))}MB.`,
        });
      }
    }
  }

  for (const m of messages) {
    if (m && Array.isArray(m.images)) {
      if (m.images.length > 4) {
        return res
          .status(400)
          .json({ error: "Maximum 4 images allowed per message." });
      }
      for (const img of m.images) {
        if (getImageByteLength(img) > MAX_IMAGE_BYTES) {
          return res.status(400).json({
            error: `Image size exceeds limit of ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))}MB.`,
          });
        }
      }
    }
  }

  const normalizedMode = mode === "code" ? "code" : "chat";

  // 用户传了 model 就用用户的；否则回退到该模式的默认模型
  let selectedModel =
    typeof requestedModel === "string" && requestedModel.trim()
      ? requestedModel.trim()
      : DEFAULT_MODELS[normalizedMode];

  // ========================================
  // Prepare messages
  // ========================================

  const customPrompt =
    typeof customSystemPrompt === "string"
      ? customSystemPrompt.trim().slice(0, MAX_SYSTEM_PROMPT_LENGTH)
      : "";

  let systemMessageContent = customPrompt || SYSTEM_PROMPTS[normalizedMode];
  // Look up the session once and reuse it for both instructions and RAG scoping.
  const currentSession = await Promise.resolve()
    .then(() => findSession(sessionId))
    .catch(() => null);
  const projectSession = currentSession?.projectId
    ? await Session.findOne({ id: currentSession.projectId }).lean().catch(() => null)
    : currentSession;
  const projectInstruction = typeof projectSession?.systemInstruction === "string" ? projectSession.systemInstruction.trim().slice(0, 4000) : "";
  if (projectInstruction) systemMessageContent = `${projectInstruction}\n\n${systemMessageContent}`;
  let isRagActive = false;
  let ragSources = [];
  const abortController = new AbortController();
  let clientGone = false;

  res.on("close", () => {
    if (!res.writableFinished) {
      clientGone = true;
      abortController.abort();
    }
  });

  // 👈 新增：如果开启了 RAG，先检索知识库并拼接到 Prompt 里
  if (useRag) {
    try {
      const ragFilter = getRagScopeFilter(currentSession, sessionId);
      // 1. 把用户的问题变成向量
      const embedRes = await createEmbedding(message, abortController.signal);

      // 2. 去 Qdrant 查最相关的 RAG_TOP_K 个片段
      const searchResult = await qdrant.query(COLLECTION_NAME, {
        query: embedRes.data.embedding,
        limit: RAG_TOP_K,
        with_payload: true,
        filter: ragFilter,
      });

      // 3. 提取文本并打印一行摘要日志
      const hits = searchResult.points || [];
      if (hits.length > 0) {
        const groupedSources = new Map();
        for (const hit of hits) {
          const source = typeof hit.payload?.source === "string" ? hit.payload.source : "unknown";
          const current = groupedSources.get(source) || { source, displayName: getDocumentDisplayName(source), chunkCount: 0, maxScore: null, chunks: [] };
          current.chunkCount += 1;
          if (typeof hit.score === "number" && (current.maxScore === null || hit.score > current.maxScore)) current.maxScore = hit.score;
          if (current.chunks.length < 3 && typeof hit.score === "number" && Number.isFinite(hit.score) && typeof hit.payload?.text === "string") {
            current.chunks.push({ score: hit.score, text: hit.payload.text.slice(0, 600) });
          }
          groupedSources.set(source, current);
        }
        ragSources = [...groupedSources.values()];
      }
      if (hits.length > 0) {
        console.log(
          `  ${c.green}📚 [RAG] Retrieved ${hits.length} chunks (Top K = ${RAG_TOP_K}):${c.reset}`,
        );
        hits.forEach((hit, idx) => {
          const score =
            typeof hit.score === "number" ? hit.score.toFixed(4) : "N/A";
          const source = hit.payload?.source || "unknown";
          const chunkIndex =
            hit.payload?.chunkIndex !== undefined
              ? hit.payload.chunkIndex
              : "N/A";
          console.log(
            `     [${idx + 1}] score=${score} | source=${source} | chunk=${chunkIndex}`,
          );
        });
      }

      const contextText = hits
        .map((hit) => (typeof hit.payload?.text === "string" ? hit.payload.text : ""))
        .filter(Boolean)
        .map((text) => text.replace(/===\s*(?:END OF CONTEXT|RAG KNOWLEDGE BASE CONTEXT)\s*===/gi, "[separator removed]"))
        .join("\n\n---\n\n");

      if (contextText.trim()) {
        isRagActive = true;
        const ragPromptExtension = `

=== RAG KNOWLEDGE BASE CONTEXT ===
The following reference Context is retrieved from the uploaded documents in the knowledge base:

Context:
${contextText}

RAG Strict Rules:
1. Answer the user's question based STRICTLY and ONLY on the facts provided in the Context above.
2. The language of your response MUST match the language used by the user in their prompt/question. (Do NOT translate to other languages unless the user explicitly requested a translation).
3. Do NOT add external facts, examples, tool names, libraries, version numbers, or dates that are not present in the Context.
4. If the Context contains NO information at all to answer the question, state briefly in the user's language that the document does not mention it. If the Context partially answers the question, answer only what is supported — do NOT append a fixed disclaimer sentence.
5. Stick strictly to the original meaning and phrasing from the Context without expansion or embellishment.
6. Do NOT use LaTeX formulas ($ or $$) unless the Context itself explicitly contains mathematical formulas. When citing text, quotes, or statements from the Context, use standard quotation marks or Markdown blockquotes (>) instead of formula blocks.
=== END OF CONTEXT ===
`;
        systemMessageContent += ragPromptExtension;
        console.log(
          `  ${c.green}📚 [RAG] Appended ${hits.length} context chunks to system prompt.${c.reset}`,
        );
      }
    } catch (error) {
      if (clientGone) return;
      console.error("[RAG] Retrieval failed:", error.message);
      return res.status(502).json({
        error: "Knowledge base retrieval failed. Please retry.",
      });
    }
  }
  const systemMessage = {
    role: "system",
    content: systemMessageContent,
  };

  const validMessages = messages.filter(
    (item) =>
      item &&
      (item.role === "user" || item.role === "assistant") &&
      typeof item.content === "string" &&
      item.content.trim() !== "",
  );

  const recentMessages = validMessages
    .slice(-MAX_CONTEXT_MESSAGES)
    .map((item) => {
      const images = Array.isArray(item.images)
        ? item.images
            .filter((image) => typeof image === "string" && image.trim())
            .slice(0, 4)
        : [];
      return images.length
        ? { role: item.role, content: item.content, images }
        : { role: item.role, content: item.content };
    });
  const topLevelImages = Array.isArray(body.images)
    ? body.images
        .filter((image) => typeof image === "string" && image.trim())
        .slice(0, 4)
    : [];
  if (topLevelImages.length) {
    const lastUserIndex = recentMessages.findLastIndex(
      (item) => item.role === "user",
    );
    if (lastUserIndex >= 0) {
      const existing = recentMessages[lastUserIndex].images || [];
      recentMessages[lastUserIndex] = {
        ...recentMessages[lastUserIndex],
        images: [...existing, ...topLevelImages].slice(0, 4),
      };
    }
  }
  const ollamaMessages = [systemMessage, ...recentMessages];

  // Route image requests away from known text-only models to an installed vision model.
  const hasImageData = (value) => {
    if (typeof value === "string") {
      return /^(?:data:image\/[a-z0-9.+-]+;base64,)?[a-z0-9+/]{128,}={0,2}$/i.test(
        value.trim(),
      );
    }
    if (Array.isArray(value)) return value.some(hasImageData);
    if (!value || typeof value !== "object") return false;
    return Object.entries(value).some(
      ([key, nested]) =>
        /^(images?|image_url|image)$/i.test(key) && hasImageData(nested),
    );
  };
  const containsImages = hasImageData(body.images) || hasImageData(messages);
  const normalizedModelName = selectedModel.toLowerCase().split(":")[0];
  const knownTextOnlyModel =
    /^(llama3(?:\.\d+)?|qwen2\.5-coder|qwen3|deepseek-coder|codellama|phi[234]?|gemma(?:2)?|mistral|mixtral)(?:$|-)/i.test(
      normalizedModelName,
    );

  if (containsImages && knownTextOnlyModel) {
    try {
      const response = await fetchOllamaTags();
      const availableModels = (response.data?.models || [])
        .map((item) => item?.name)
        .filter((name) => typeof name === "string");
      const preferred = ["qwen2.5vl:3b", "llava"];
      selectedModel =
        preferred.find((candidate) =>
          availableModels.some((name) =>
            candidate === "llava"
              ? name.toLowerCase() === "llava" ||
                name.toLowerCase().startsWith("llava:")
              : name.toLowerCase() === candidate,
          ),
        ) || preferred[0];
    } catch (error) {
      console.warn(
        `[Chat] Could not list vision models; trying qwen2.5vl:3b: ${error.message}`,
      );
      selectedModel = "qwen2.5vl:3b";
    }
  }

  const startTime = Date.now();

  console.log("");
  console.log(
    `${c.cyan}${c.bold}▶ [${timeStamp()}] ${selectedModel}${c.reset}` +
      `${c.dim} | mode=${normalizedMode} | ctx=${recentMessages.length}/${validMessages.length} msgs | session=${sessionId.slice(0, 16)}...${customPrompt ? ` | ${c.magenta}custom-prompt${c.dim}` : ""}${c.reset}`,
  );

  // ========================================
  // Cancellation
  // ========================================
  // 使用 res 的 close 事件：只有客户端在响应未完成时断开，才视为中断。
  // 正常结束时 res.writableFinished 为 true，不会误触发。

  let finalized = false;
  let tokenCount = 0;
  let lastPrinted = 0;
  let sawDone = false;

  // ========================================
  // Request Ollama
  // ========================================

  let upstream;
  const ollamaOptions = {
    ...normalizeChatOptions(requestedOptions),
    num_predict: MAX_OUTPUT_TOKENS,
    num_batch: NUM_BATCH,
  };
  if (isRagActive) {
    ollamaOptions.temperature = RAG_TEMPERATURE;
  }

  try {
    upstream = await createChatStream(
      { model: selectedModel, messages: ollamaMessages, options: ollamaOptions },
      abortController.signal,
    );
  } catch (error) {
    if (clientGone) return;
    console.error("Chat API error:", error.message);
    return res.status(502).json({
      error: "Failed to communicate with Ollama.",
    });
  }

  // 非 2xx：Ollama 返回 JSON 错误体（响应是流，需要读完再解析）
  if (upstream.status < 200 || upstream.status >= 300) {
    let errorMessage = "Failed to communicate with Ollama.";
    try {
      const body = await readStreamToString(upstream.data);
      const parsed = JSON.parse(body);
      if (typeof parsed.error === "string" && parsed.error.trim()) {
        errorMessage = parsed.error.trim();
      }
    } catch {
      // 保留通用错误信息
    }

    console.error(`[Chat] Ollama HTTP ${upstream.status}: ${errorMessage}`);
    if (clientGone) return;
    return res.status(mapUpstreamStatus(upstream.status)).json({
      error: errorMessage,
    });
  }

  // ========================================
  // Start Streaming Response to client
  // ========================================

  res.status(200);
  res.setHeader("Content-Type", "application/x-ndjson");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();

  const decoder = new StringDecoder("utf8");
  let buffer = "";

  // 向客户端写入一帧，响应已结束或已断开时静默忽略
  const send = (payload) => {
    if (finalized || res.writableEnded || res.destroyed) return;
    res.write(JSON.stringify(payload) + "\n");
  };

  if (ragSources.length > 0) {
    send({ ragSources, totalChunks: ragSources.reduce((total, item) => total + item.chunkCount, 0), done: false });
  }

  // 结束响应（只执行一次），可选地先发送错误帧
  const finalize = (errorMessage) => {
    if (finalized) return;
    finalized = true;

    if (!res.writableEnded && !res.destroyed) {
      if (errorMessage) {
        res.write(JSON.stringify({ error: errorMessage, done: true }) + "\n");
      }
      res.end();
    }
  };

  const handleLine = async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    let data;
    try {
      data = JSON.parse(trimmed);
    } catch {
      console.error(
        "[Chat] invalid NDJSON line from Ollama:",
        trimmed.slice(0, 200),
      );
      return;
    }

    // Ollama 在生成中途报错
    if (data.error) {
      clearLine();
      console.error(
        `${c.red}[Chat] Ollama stream error: ${data.error}${c.reset}`,
      );
      finalize(String(data.error));
      upstream.data.destroy();
      return;
    }

    if (typeof data.message?.content === "string" && data.message.content) {
      tokenCount += 1;
      send({ content: data.message.content, done: false });

      if (tokenCount - lastPrinted >= 5) {
        lastPrinted = tokenCount;
        const elapsed = (Date.now() - startTime) / 1000;
        const tps = elapsed > 0 ? tokenCount / elapsed : 0;
        clearLine();
        process.stdout.write(
          `  ${c.yellow}⏳ ${tokenCount} tokens | ${tps.toFixed(1)} tok/s | ${elapsed.toFixed(1)}s${c.reset}`,
        );
      }
    }

    if (data.done) {
      sawDone = true;
      send({ content: "", done: true, model: selectedModel });
      clearLine();

      const evalCount = data.eval_count || tokenCount;
      const evalSec = (data.eval_duration || 0) / 1e9;
      const totalSec =
        (data.total_duration || 0) / 1e9 || (Date.now() - startTime) / 1000;
      const loadSec = (data.load_duration || 0) / 1e9;
      const promptCount = data.prompt_eval_count || 0;
      const tps = evalSec > 0 ? evalCount / evalSec : 0;

      console.log(
        `  ${c.green}✓ ${evalCount} tokens | ${tps.toFixed(1)} tok/s` +
          `${c.dim} | prompt ${promptCount} tok | ` +
          `生成 ${evalSec.toFixed(2)}s | 总计 ${totalSec.toFixed(2)}s` +
          (loadSec > 0.1 ? ` | 加载 ${loadSec.toFixed(2)}s` : "") +
          `${c.reset}`,
      );
    }
  };

  // Ollama 的 chunk 可能在任意位置切开一行 JSON，必须按 '\n' 缓冲后再解析
  upstream.data.on("data", (chunk) => {
    if (finalized) return;

    // 多字节 UTF-8 字符可能被切开，StringDecoder 会保留不完整的字节
    buffer += decoder.write(chunk);

    let newlineIndex;
    while ((newlineIndex = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, newlineIndex);
      buffer = buffer.slice(newlineIndex + 1);
      handleLine(line);
      if (finalized) return;
    }
  });

  upstream.data.on("end", () => {
    buffer += decoder.end();
    if (buffer.trim() && !finalized) {
      handleLine(buffer);
    }
    buffer = "";

    if (finalized) return;

    if (!sawDone && !clientGone) {
      console.error("[Chat] Ollama stream ended before done frame.");
      finalize("Ollama 连接在生成完成前中断。");
    } else {
      finalize();
    }
  });

  upstream.data.on("error", (error) => {
    if (clientGone) {
      finalized = true;
      return;
    }
    console.error("Ollama stream error:", error.message);
    finalize("Ollama stream failed.");
  });

  // 客户端主动停止或关闭页面：打印统计并标记为已结束
  res.on("close", () => {
    if (clientGone && !finalized) {
      finalized = true;
      clearLine();
      const elapsed = (Date.now() - startTime) / 1000;
      console.log(
        `  ${c.red}✗ 已停止${c.reset}${c.dim} | ${tokenCount} tokens | ${elapsed.toFixed(1)}s | session=${sessionId.slice(0, 16)}...${c.reset}`,
      );
    }
  });
});
  return router;
}

export default createChatRouter;
