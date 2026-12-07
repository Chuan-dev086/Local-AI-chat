// backend/models/Session.js
import mongoose from "mongoose";

export const normalizeSessionType = (type) => type === "project" ? "project" : "chat";

const sessionSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    type: { type: String, enum: ["chat", "project"], default: "chat", index: true },
    projectId: { type: String, default: null, index: true },
    title: { type: String, required: true, default: "New Chat" },
    mode: { type: String, enum: ["chat", "code"], default: "chat" },
    model: { type: String, required: true },
    systemPrompt: { type: String, default: "" },
    systemInstruction: { type: String, default: "", maxlength: 4000 },
    isPinned: { type: Boolean, default: false, index: true },
  },
  {
    timestamps: true,
  },
);

export const Session = mongoose.model("Session", sessionSchema);
