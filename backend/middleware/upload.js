import multer from "multer";
import { MAX_UPLOAD_MB } from "../config/env.js";

const allowedExtensions = new Set([".pdf", ".md", ".markdown", ".txt", ".csv"]);
const allowedMimeTypes = new Set(["application/pdf", "text/markdown", "text/plain", "text/csv", "application/csv", "application/vnd.ms-excel", "", "application/octet-stream"]);

export const upload = multer({
  dest: "uploads/",
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const extension = (file.originalname || "").toLowerCase().match(/\.[^.]+$/)?.[0];
    if (!allowedExtensions.has(extension) || !allowedMimeTypes.has(file.mimetype)) {
      const err = new Error("Only PDF, Markdown, TXT, and CSV files are allowed.");
      err.code = "INVALID_FILE_TYPE";
      return cb(err, false);
    }
    cb(null, true);
  },
});
