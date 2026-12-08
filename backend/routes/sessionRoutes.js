import express from "express";
import {
  MAX_IMAGE_BYTES,
  MAX_MESSAGES_PER_SESSION,
  MAX_MESSAGE_CONTENT_LENGTH,
} from "../config/env.js";
import { Session, normalizeSessionType } from "../models/Session.js";
import { Message } from "../models/Message.js";
import { Document } from "../models/Document.js";
import { getImageByteLength } from "../utils/images.js";
import { c } from "../utils/terminal.js";
import { COLLECTION_NAME, qdrant } from "../rag-pipeline.js";

const router = express.Router();
export const MAX_SYSTEM_INSTRUCTION_LENGTH = 4000;
export function normalizeSystemInstruction(value) { return typeof value === "string" ? value.trim().slice(0, MAX_SYSTEM_INSTRUCTION_LENGTH) : ""; }

export function normalizeRagSources(value) {
  if (!Array.isArray(value) || value.length > 20) return undefined;
  const sources = value
    .filter((item) => item && typeof item.source === "string" && item.source.length <= 256 && typeof item.displayName === "string" && item.displayName.length <= 256 && Number.isInteger(item.chunkCount) && item.chunkCount > 0 && item.chunkCount <= 100000 && (item.maxScore === null || (typeof item.maxScore === "number" && Number.isFinite(item.maxScore) && item.maxScore >= -1 && item.maxScore <= 1)))
    .map((item) => {
      const chunks = Array.isArray(item.chunks) ? item.chunks.slice(0, 3).filter((chunk) => chunk && typeof chunk.text === "string" && Number.isFinite(chunk.score) && chunk.score >= -1 && chunk.score <= 1).map((chunk) => ({ score: chunk.score, text: chunk.text.slice(0, 600) })) : undefined;
      return { source: item.source, displayName: item.displayName, chunkCount: item.chunkCount, maxScore: item.maxScore, ...(chunks?.length ? { chunks } : {}) };
    });
  return sources.length ? sources : undefined;
}

// Validate a messages payload and build Mongo upsert operations for it.
// Shared by the full-replace PUT and the incremental POST routes.
// Returns { error } on invalid input, otherwise { valid, bulkOps }.
export function prepareMessageUpserts(sessionId, messages) {
  if (!Array.isArray(messages)) {
    return { error: "messages must be an array." };
  }

  // Every message needs a client id so later syncs can address it.
  if (messages.some((m) => !m || typeof m.id !== "string" || !m.id || m.id.length > 128)) {
    return { error: "Each message must have a string id (max 128 chars)." };
  }

  // Cap the number of messages per request
  if (messages.length > MAX_MESSAGES_PER_SESSION) {
    return { error: `Too many messages (max ${MAX_MESSAGES_PER_SESSION}).` };
  }

  // Reject the whole request if any image exceeds the size limit
  for (const m of messages) {
    if (m && typeof m.imageBase64 === "string" && m.imageBase64.trim()) {
      if (getImageByteLength(m.imageBase64) > MAX_IMAGE_BYTES) {
        return {
          error: `Image size exceeds limit of ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))}MB.`,
        };
      }
    }
  }

  // Keep valid roles with string content; assistant messages must be non-empty
  const valid = messages.filter(
    (m) =>
      m &&
      (m.role === "user" || m.role === "assistant") &&
      typeof m.content === "string" &&
      (m.role === "user" || m.content.trim() !== ""),
  );

  // Cap the length of each message
  for (const m of valid) {
    if (m.content.length > MAX_MESSAGE_CONTENT_LENGTH) {
      return {
        error: `Message content exceeds limit (${MAX_MESSAGE_CONTENT_LENGTH} chars).`,
      };
    }
  }

  const bulkOps = valid.map((m) => {
    const msgId = m.id;
    return {
      updateOne: {
        filter: { sessionId, id: msgId },
        update: {
          $set: {
            id: msgId,
            sessionId,
            role: m.role,
            content: m.content,
            file: typeof m.file === "string" ? m.file : undefined,
            fileContent: typeof m.fileContent === "string" ? m.fileContent : undefined,
            imageBase64: typeof m.imageBase64 === "string" ? m.imageBase64 : undefined,
            mimeType: typeof m.mimeType === "string" ? m.mimeType : undefined,
            ragSources: normalizeRagSources(m.ragSources),
            createdAt: typeof m.createdAt === "string" ? m.createdAt : new Date().toISOString(),
          },
        },
        upsert: true,
      },
    };
  });

  return { valid, bulkOps };
}

// ========================================
// Search session titles and message content
// ========================================
export const MAX_SEARCH_QUERY_LENGTH = 200;
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

router.get("/sessions/search", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const projectId = typeof req.query.projectId === "string" ? req.query.projectId.trim() : "";
  if (!q || q.length > MAX_SEARCH_QUERY_LENGTH) {
    return res.status(400).json({ error: `q must be 1-${MAX_SEARCH_QUERY_LENGTH} characters.` });
  }
  try {
    // ponytail: case-insensitive regex scans every message (O(n)); fine for a
    // local single-user DB. Upgrade path: a MongoDB text index + $text query.
    const pattern = new RegExp(escapeRegex(q), "i");
    const scopeIds = projectId
      ? (await Session.find({ projectId }).select("id").lean()).map((s) => s.id)
      : null;

    const [titleHits, messageHits] = await Promise.all([
      Session.find({ ...(projectId ? { projectId } : {}), title: pattern }).select("id").lean(),
      Message.find({ ...(scopeIds ? { sessionId: { $in: scopeIds } } : {}), content: pattern })
        .select("id sessionId content")
        .limit(200)
        .lean(),
    ]);

    // Keep up to 3 matching message snippets per session.
    const snippets = new Map();
    for (const m of messageHits) {
      const list = snippets.get(m.sessionId) || [];
      if (list.length < 3) list.push({ id: m.id, content: m.content.slice(0, 200) });
      snippets.set(m.sessionId, list);
    }
    const ids = [...new Set([...titleHits.map((s) => s.id), ...snippets.keys()])];
    const sessions = ids.length
      ? await Session.find({ id: { $in: ids } }).sort({ isPinned: -1, updatedAt: -1 }).lean()
      : [];

    res.json({
      sessions: sessions.map((s) => ({ ...s, type: s.type || "chat", matchedMessages: snippets.get(s.id) || [] })),
    });
  } catch (error) {
    console.error("[Sessions] Search failed:", error.message);
    res.status(500).json({ error: "Failed to search sessions." });
  }
});

router.get("/sessions", async (req, res) => {
  try {
    const projectId = typeof req.query.projectId === "string" ? req.query.projectId.trim() : "";
    // Metadata only; messages are fetched per session via GET /sessions/:id/messages.
    const sessions = await Session.aggregate([
      ...(projectId ? [{ $match: { projectId } }] : []),
      { $sort: { isPinned: -1, updatedAt: -1 } },
      { $addFields: { type: { $ifNull: ["$type", "chat"] } } },
    ]);

    res.json({ sessions });
  } catch (error) {
    console.error(
      "[Sessions] Failed to fetch sessions:",
      error.message,
    );
    res.status(500).json({ error: "Failed to fetch chat sessions." });
  }
});

// ========================================
// Clear all sessions and messages (Delete all)
// ========================================
router.delete("/sessions", async (req, res) => {
  try {
    const projects = await Session.find({ type: "project" }).select("id");
    if (projects.length) {
      const collections = await qdrant.getCollections();
      if (collections.collections.some((item) => item.name === COLLECTION_NAME)) {
        for (const project of projects) {
          await qdrant.delete(COLLECTION_NAME, {
            filter: { must: [{ key: "projectSessionId", match: { value: project.id } }] },
            wait: true,
          });
        }
      }
    }
    await Session.deleteMany({});
    await Message.deleteMany({});
    // Project documents are gone with their projects; global documents are kept.
    await Document.deleteMany({ sessionId: { $ne: "" } });
    console.log(
      `  ${c.yellow}🗑️ [DB] All sessions and messages cleared.${c.reset}`,
    );
    res.json({ success: true, message: "All chats cleared." });
  } catch (error) {
    console.error("[Sessions] Failed to clear all sessions:", error.message);
    res.status(500).json({ error: "Failed to clear all chats." });
  }
});

// ========================================
// Delete a session and all its associated messages
// ========================================
router.delete("/sessions/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || typeof id !== "string" || id.length > 128) {
      return res.status(400).json({ error: "Invalid session id." });
    }

    const existingSession = await Session.findOne({ id });
    if (!existingSession) return res.status(404).json({ error: "Session not found." });
    if (existingSession.type === "project") {
      try {
        const collections = await qdrant.getCollections();
        if (collections.collections.some((item) => item.name === COLLECTION_NAME)) {
          await qdrant.delete(COLLECTION_NAME, {
            filter: { must: [{ key: "projectSessionId", match: { value: id } }] },
            wait: true,
          });
        }
      } catch (error) {
        console.error("[Sessions] Failed to clean project vectors:", error.message);
        return res.status(502).json({ error: "Failed to clean project files." });
      }
    }

    // 1. Delete the session document
    const deletedSession = await Session.findOneAndDelete({ id });
    if (!deletedSession) {
      return res.status(404).json({ error: "Session not found." });
    }

    // 2. Cascade delete all child sessions (for projects) and their messages
    if (existingSession.type === "project") {
      const childSessions = await Session.find({ projectId: id }).select("id").lean();
      const childIds = childSessions.map((s) => s.id).filter(Boolean);
      if (childIds.length) {
        await Message.deleteMany({ sessionId: { $in: childIds } });
        await Session.deleteMany({ projectId: id });
      }
    }

    // 3. Cascade delete all messages belonging to this session
    await Message.deleteMany({ sessionId: id });
    await Document.deleteMany({ sessionId: id });
    await qdrant.delete(COLLECTION_NAME, { filter: { must: [{ key: "sessionId", match: { value: id } }] }, wait: true }).catch((error) => console.warn("[Sessions] Qdrant cleanup failed:", error.message));

    console.log(
      `  ${c.yellow}🗑️ [DB] Session ${id.slice(0, 8)} and its messages deleted.${c.reset}`,
    );
    res.json({ success: true, sessionId: id });
  } catch (error) {
    console.error("[Sessions] Failed to delete session:", error.message);
    res.status(500).json({ error: "Failed to delete chat session." });
  }
});

// ========================================
// Rename or update session (Title, Model, Mode)
// ========================================
router.patch("/sessions/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || typeof id !== "string" || id.length > 128) {
      return res.status(400).json({ error: "Invalid session id." });
    }

    const { title, model, mode, type, systemPrompt } = req.body;

    // E3: 字段格式校验
    if (title !== undefined) {
      if (typeof title !== "string" || title.trim().length === 0) {
        return res.status(400).json({ error: "title must be a non-empty string." });
      }
      if (title.length > 100) {
        return res.status(400).json({ error: "title must be ≤ 100 chars." });
      }
    }
    if (model !== undefined && (typeof model !== "string" || model.length > 128)) {
      return res.status(400).json({ error: "model must be a string ≤ 128 chars." });
    }
    if (mode !== undefined && mode !== "chat" && mode !== "code") {
      return res.status(400).json({ error: "mode must be 'chat' or 'code'." });
    }
    if (systemPrompt !== undefined && typeof systemPrompt !== "string") {
      return res.status(400).json({ error: "systemPrompt must be a string." });
    }

    const updateFields = { updatedAt: new Date() };
    if (title && typeof title === "string" && title.trim()) {
      updateFields.title = title.trim();
    }
    if (model && typeof model === "string") {
      updateFields.model = model;
    }
    if (mode && (mode === "chat" || mode === "code")) {
      updateFields.mode = mode;
    }
    if (type !== undefined) updateFields.type = normalizeSessionType(type);
    if (systemPrompt !== undefined) updateFields.systemPrompt = systemPrompt.slice(0, 4000);

    const updatedSession = await Session.findOneAndUpdate(
      { id },
      { $set: updateFields },
      { returnDocument: "after" },
    );

    if (!updatedSession) {
      return res.status(404).json({ error: "Session not found." });
    }

    res.json({ success: true, session: updatedSession });
  } catch (error) {
    console.error("[Sessions] Failed to update session:", error.message);
    res.status(500).json({ error: "Failed to update chat session." });
  }
});

// ========================================
// Toggle session pin status
// ========================================
router.patch("/sessions/:id/pin", async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || typeof id !== "string" || id.length > 128) {
      return res.status(400).json({ error: "Invalid session id." });
    }

    const { isPinned } = req.body;

    if (typeof isPinned !== "boolean") {
      return res
        .status(400)
        .json({ error: "isPinned must be a boolean value." });
    }

    const updatedSession = await Session.findOneAndUpdate(
      { id },
      { $set: { isPinned } },
      { returnDocument: "after" },
    );

    if (!updatedSession) {
      return res.status(404).json({ error: "Session not found." });
    }

    res.json({ success: true, session: updatedSession });
  } catch (error) {
    console.error("[Sessions] Failed to toggle pin status:", error.message);
    res.status(500).json({ error: "Failed to update pin status." });
  }
});

// ========================================
// Replace all messages of a session (frontend is source of truth)
// ========================================
router.put("/sessions/:id/messages", async (req, res) => {
  try {
    const { id } = req.params;

    // E3: :id 长度验证
    if (!id || typeof id !== "string" || id.length > 128) {
      return res.status(400).json({ error: "Invalid session id." });
    }

    if (!(await Session.findOne({ id }))) {
      return res.status(404).json({ error: "Session not found." });
    }

    const prepared = prepareMessageUpserts(id, req.body?.messages);
    if (prepared.error) {
      return res.status(400).json({ error: prepared.error });
    }
    const { valid, bulkOps } = prepared;

    // 1. Upsert every message first; only continue if all writes succeed
    if (bulkOps.length > 0) {
      await Message.bulkWrite(bulkOps, { ordered: false });
    }

    // 2. 仅在写入全部成功后，删除不在本次列表中的旧消息
    const validIds = valid.map((m) => m.id);
    await Message.deleteMany({ sessionId: id, id: { $nin: validIds } });

    // 更新 session 的 updatedAt，维持会话列表排序
    await Session.updateOne({ id }, { $set: { updatedAt: new Date() } });

    console.log(
      `  ${c.green}💾 [DB] Messages synced for session ${id.slice(0, 8)}: ${valid.length} msg(s).${c.reset}`,
    );

    res.json({ success: true, count: valid.length });
  } catch (error) {
    console.error("[Messages] Failed to sync messages:", error.message);
    res.status(500).json({ error: "Failed to sync session messages." });
  }
});

// ========================================
// Fetch messages of one session on demand
// ========================================
router.get("/sessions/:id/messages", async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || typeof id !== "string" || id.length > 128) {
      return res.status(400).json({ error: "Invalid session id." });
    }
    if (!(await Session.findOne({ id }))) {
      return res.status(404).json({ error: "Session not found." });
    }
    // createdAt is an ISO string, so lexical sort is chronological.
    const messages = await Message.find({ sessionId: id }).sort({ createdAt: 1 }).lean();
    res.json({ messages });
  } catch (error) {
    console.error("[Messages] Failed to fetch messages:", error.message);
    res.status(500).json({ error: "Failed to fetch session messages." });
  }
});

// ========================================
// Incrementally upsert new or changed messages (never deletes)
// ========================================
router.post("/sessions/:id/messages", async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || typeof id !== "string" || id.length > 128) {
      return res.status(400).json({ error: "Invalid session id." });
    }
    if (!(await Session.findOne({ id }))) {
      return res.status(404).json({ error: "Session not found." });
    }

    const prepared = prepareMessageUpserts(id, req.body?.messages);
    if (prepared.error) {
      return res.status(400).json({ error: prepared.error });
    }
    const { bulkOps } = prepared;

    if (bulkOps.length > 0) {
      await Message.bulkWrite(bulkOps, { ordered: false });
    }
    await Session.updateOne({ id }, { $set: { updatedAt: new Date() } });

    res.json({ success: true, count: bulkOps.length });
  } catch (error) {
    console.error("[Messages] Failed to upsert messages:", error.message);
    res.status(500).json({ error: "Failed to upsert session messages." });
  }
});

router.post("/sessions", async (req, res) => {
  try {
    const { id, title, mode, model, systemPrompt, systemInstruction, type, projectId } = req.body;
    if (!id || typeof id !== "string" || id.length > 128) {
      return res
        .status(400)
        .json({ error: "Session id is required and must be ≤ 128 chars." });
    }
    if (projectId !== undefined && projectId !== null && (typeof projectId !== "string" || projectId.length > 128)) {
      return res.status(400).json({ error: "projectId must be a string ≤ 128 chars." });
    }
    if (!model || typeof model !== "string" || model.length > 128) {
      return res
        .status(400)
        .json({ error: "model is required and must be ≤ 128 chars." });
    }
    if (title !== undefined && (typeof title !== "string" || title.length > 100)) {
      return res
        .status(400)
        .json({ error: "title must be a string ≤ 100 chars." });
    }
    if (systemPrompt !== undefined && typeof systemPrompt !== "string") {
      return res.status(400).json({ error: "systemPrompt must be a string." });
    }
    if (systemInstruction !== undefined && typeof systemInstruction !== "string") return res.status(400).json({ error: "systemInstruction must be a string." });
    const newSession = new Session({
      id,
      title: title || "New Chat",
      mode: mode === "code" ? "code" : "chat",
      type: normalizeSessionType(type),
      projectId: typeof projectId === "string" && projectId.trim() ? projectId.trim() : null,
      model,
      systemPrompt: systemPrompt || "",
      systemInstruction: normalizeSystemInstruction(systemInstruction),
    });
    await newSession.save();
    res.status(201).json(newSession);
  } catch (error) {
    console.error("[Sessions] Failed to create session:", error.message);
    res.status(500).json({ error: "Failed to create chat session." });
  }
});

export default router;
