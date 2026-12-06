import express from "express";
import multer from "multer";
import fs from "fs/promises";
import { MAX_PDF_CHARS, MAX_UPLOAD_MB } from "../config/env.js";
import { upload } from "../middleware/upload.js";
import {
  COLLECTION_NAME,
  getDocumentDisplayName,
  normalizeOriginalName,
  processDocumentToQdrant,
  qdrant,
} from "../rag-pipeline.js";
import { c } from "../utils/terminal.js";
import { Session } from "../models/Session.js";
import { Document } from "../models/Document.js";

const router = express.Router();
let ragQdrant = qdrant;
export function setRagQdrantClientForTests(client) { ragQdrant = client; }

router.post(
  "/rag/upload",
  (req, res, next) => {
    upload.single("file")(req, res, async (err) => {
      if (err) {
        if (req.file?.path) {
          await fs.unlink(req.file.path).catch(() => {});
        }
        if (err instanceof multer.MulterError) {
          if (err.code === "LIMIT_FILE_SIZE") {
            return res.status(413).json({
              error: `文件大小超出限制，最大允许 ${MAX_UPLOAD_MB}MB。`,
            });
          }
          return res.status(400).json({ error: err.message });
        }
        if (err.code === "INVALID_FILE_TYPE") {
          return res.status(400).json({ error: err.message });
        }
        return res
          .status(400)
          .json({ error: err.message || "文件上传失败。" });
      }
      next();
    });
  },
  async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded." });
    }

    const filePath = req.file.path;
    const originalName = normalizeOriginalName(req.file.originalname);
    const sessionId = typeof req.body?.sessionId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(req.body.sessionId) ? req.body.sessionId : "";
    if (!sessionId) { await fs.unlink(filePath).catch(() => {}); return res.status(400).json({ error: "Valid sessionId is required." }); }

    console.log(`\n📥 [RAG] Received file: ${originalName}`);

    try {
      // 1. 校验文件头部魔数（必须以 "%PDF-" 开头）
      if (/\.pdf$/i.test(originalName)) {
        const handle = await fs.open(filePath, "r");
        const magicBuffer = Buffer.alloc(5);
        await handle.read(magicBuffer, 0, 5, 0);
        await handle.close();
        if (magicBuffer.toString("utf-8") !== "%PDF-") {
          await fs.unlink(filePath).catch(() => {});
          return res.status(400).json({ error: "文件格式非法：缺少有效的 PDF 魔数标识 (%PDF-)。" });
        }
      }

      // 2. 调用处理函数，解析并存入 Qdrant
      const projectSessionId = typeof req.body?.sessionId === "string" ? req.body.sessionId : "";
      if (projectSessionId && !(await Session.findOne({ id: projectSessionId, type: "project" }))) {
        await fs.unlink(filePath).catch(() => {});
        return res.status(400).json({ error: "A valid project sessionId is required." });
      }
      await processDocumentToQdrant(filePath, originalName, projectSessionId || undefined);

      // 处理完成后，删除本地暂存的临时文件
      await fs.unlink(filePath).catch(() => {});

      res.json({
        success: true,
        message: "Document processed and added to knowledge base.",
      });
    } catch (error) {
      console.error("❌ [RAG] Failed to process document:", error);

      // 即使报错也要清理临时文件
      await fs.unlink(filePath).catch(() => {});

      if (error.code === "EMPTY_PDF_CONTENT") {
        return res.status(400).json({
          error: `PDF 中没有可提取的文本，可能是扫描件或图片 PDF。`,
        });
      }
      if (error.code === "PDF_TOO_LONG") {
        return res.status(413).json({
          error: `PDF 文本过长，超过 ${MAX_PDF_CHARS.toLocaleString()} 字符上限。`,
        });
      }
      res.status(500).json({
        error: error.message || "Failed to process document.",
      });
    }
  },
);

router.get("/rag/documents", async (req, res) => {
  const sessionId = typeof req.query.sessionId === "string" ? req.query.sessionId : "";
  if (!sessionId) return res.json({ documents: [] });
  try {
    const collections = await ragQdrant.getCollections();
    if (!collections.collections.some((item) => item.name === COLLECTION_NAME)) {
      return res.json({ documents: [] });
    }

    const grouped = new Map();
    let offset;
    do {
      const page = await ragQdrant.scroll(COLLECTION_NAME, {
        limit: 256,
        offset,
        with_payload: ["source", "projectSessionId", "sessionId"],
        with_vector: false,
        filter: { must: [{ key: "sessionId", match: { value: sessionId } }] },
      });
      for (const point of page.points || []) {
        const source = point.payload?.source;
        if (!source) continue;
        if (point.payload?.sessionId !== sessionId) continue;
        grouped.set(source, (grouped.get(source) || 0) + 1);
      }
      offset = page.next_page_offset;
    } while (offset !== undefined && offset !== null);

    return res.json({
      documents: [...grouped].map(([source, chunkCount]) => ({
        source,
        displayName: getDocumentDisplayName(source),
        chunkCount,
      })),
    });
  } catch (error) {
    console.error("[RAG] Failed to list documents:", error.message);
    return res.status(502).json({ error: "Knowledge base unavailable." });
  }
});

router.delete("/rag/documents", async (req, res) => {
  const source = typeof req.body?.source === "string" ? req.body.source.trim() : "";
  if (!source) return res.status(400).json({ error: "Document source is required." });
  const projectSessionId = typeof req.body?.sessionId === "string" ? req.body.sessionId : "";
  try {
    await ragQdrant.delete(COLLECTION_NAME, {
      filter: { must: [{ key: "source", match: { value: source } }, ...(projectSessionId ? [{ key: "projectSessionId", match: { value: projectSessionId } }] : [{ is_empty: { key: "projectSessionId" } }])] },
      wait: true,
    });
    await Document.deleteOne({ source, sessionId: projectSessionId });
    return res.json({ success: true, message: "Document deleted." });
  } catch (error) {
    console.error("[RAG] Failed to delete document:", error.message);
    return res.status(502).json({ error: "Knowledge base unavailable." });
  }
});

export default router;
