import mongoose from "mongoose";

const documentSchema = new mongoose.Schema({
  source: { type: String, required: true, maxlength: 256 },
  displayName: { type: String, required: true, maxlength: 256 },
  sessionId: { type: String, required: true, maxlength: 128, index: true },
  chunkCount: { type: Number, min: 1, required: true },
}, { timestamps: true });

export const Document = mongoose.model("Document", documentSchema);
