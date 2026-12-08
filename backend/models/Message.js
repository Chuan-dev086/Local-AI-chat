// backend/models/Message.js
import mongoose from "mongoose";

const messageSchema = new mongoose.Schema(
  {
    // Unique per session (see compound index below), not globally.
    id: { type: String, required: true },
    sessionId: { type: String, required: true, index: true }, // 关联字段，建立索引以提升查询性能
    role: { type: String, enum: ["user", "assistant"], required: true },
    content: { type: String, required: true },
    file: { type: String },
    fileContent: { type: String },
    imageBase64: { type: String },
    mimeType: { type: String },
    ragSources: {
      type: [{
        source: { type: String, maxlength: 256 },
        displayName: { type: String, maxlength: 256 },
        chunkCount: { type: Number, min: 1, max: 100000 },
        maxScore: { type: Number, min: -1, max: 1 },
        chunks: [{ score: { type: Number, min: -1, max: 1 }, text: { type: String, maxlength: 600 } }],
      }],
      default: undefined,
    },
    createdAt: { type: String },
  },
  {
    timestamps: true,
  },
);

// Matches the { sessionId, id } upsert filter used when syncing messages.
messageSchema.index({ sessionId: 1, id: 1 }, { unique: true });

export const Message = mongoose.model("Message", messageSchema);
