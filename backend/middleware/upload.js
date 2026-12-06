import multer from "multer";
import { MAX_UPLOAD_MB } from "../config/env.js";

export const upload = multer({
  dest: "uploads/",
  limits: {
    fileSize: MAX_UPLOAD_MB * 1024 * 1024,
    files: 1,
  },
  fileFilter: (req, file, cb) => {
    const hasPdfExt = /\.pdf$/i.test(file.originalname || "");
    const isPdfMime = file.mimetype === "application/pdf";
    if (!hasPdfExt || !isPdfMime) {
      const err = new Error("仅允许上传 PDF 格式文件 (.pdf)。");
      err.code = "INVALID_FILE_TYPE";
      return cb(err, false);
    }
    cb(null, true);
  },
});
