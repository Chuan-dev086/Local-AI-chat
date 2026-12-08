import mongoose from "mongoose";

const documentSchema = new mongoose.Schema({
  source: { type: String, required: true, maxlength: 256 },
  displayName: { type: String, required: true, maxlength: 256 },
  // Empty string marks a global (non-project) document.
  sessionId: { type: String, default: "", maxlength: 128, index: true },
  chunkCount: { type: Number, min: 1, required: true },
}, { timestamps: true });

// One metadata record per document per scope.
documentSchema.index({ source: 1, sessionId: 1 }, { unique: true });

export const Document = mongoose.model("Document", documentSchema);
