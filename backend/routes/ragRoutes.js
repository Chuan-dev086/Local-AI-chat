import express from "express";
import multer from "multer";
import fs from "fs/promises";
import { MAX_PDF_CHARS, MAX_UPLOAD_MB } from "../config/env.js";
import { upload } from "../middleware/upload.js";
import { processPDFToQdrant } from "../rag-pipeline.js";
import { c } from "../utils/terminal.js";

const router = express.Router();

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
    const originalName = req.file.originalname;

    console.log(`\n📥 [RAG] Received file: ${originalName}`);

    try {
      // 1. 校验文件头部魔数（必须以 "%PDF-" 开头）
      const handle = await fs.open(filePath, "r");
      const magicBuffer = Buffer.alloc(5);
      await handle.read(magicBuffer, 0, 5, 0);
      await handle.close();

      if (magicBuffer.toString("utf-8") !== "%PDF-") {
        await fs.unlink(filePath).catch(() => {});
        return res.status(400).json({
          error: "文件格式非法：缺少有效的 PDF 魔数标识 (%PDF-)。",
        });
      }

      // 2. 调用处理函数，解析并存入 Qdrant
      await processPDFToQdrant(filePath, originalName);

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

export default router;
