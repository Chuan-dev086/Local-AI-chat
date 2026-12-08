import { useRef, useState } from "react";
import { ChatApiError, generateChatTitle, isAbortError, planMessageSync, streamChat, syncSessionMessages } from "../api/chatApi";

const id = () => `msg_${globalThis.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}`}`;
const now = () => new Date().toISOString();
const toApiMessage = (m) => {
  if (m.role === "user" && m.imageBase64) return { role: "user", content: m.content, images: [m.imageBase64] };
  if (m.role === "user" && m.file && m.fileContent) return { role: "user", content: `[SYSTEM NOTE: The user has uploaded a file named "${m.file}". Here is the file content:]\n\`\`\`\n${m.fileContent}\n\`\`\`\n\n[User Question]:\n${m.content}` };
  return { role: m.role, content: m.content };
};

export function useChatStream({ activeSession, models, modelOptions, patchSession, patchMessage, setNotice, createSession } = {}) {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [attachedFile, setAttachedFile] = useState(null);
  const [useRag, setUseRag] = useState(false);
  const abortRef = useRef(null);
  const resolveModel = () => { if (!activeSession) return null; if (!models.length || models.includes(activeSession.model)) return activeSession.model; const fallback = activeSession.mode === "code" ? "qwen3:4b-instruct-2507-q4_K_M" : "llama3.2:3b"; return models.includes(fallback) ? fallback : models[0]; };
  const stop = () => abortRef.current?.abort();
  const generate = async ({ targetSession = activeSession, baseMessages, userMessage, sessionPatch = {} }) => {
    // Captured before the turn mutates state, to choose POST (append) vs PUT (truncate) at the end.
    const previousCount = targetSession.messages?.length ?? 0;
    const controller = new AbortController(); abortRef.current = controller; const assistantId = id(); const assistant = { id: assistantId, role: "assistant", content: "", createdAt: now() }; let finalMessages = [...baseMessages, userMessage, assistant];
    patchSession(targetSession.id, (s) => ({ ...s, ...sessionPatch, messages: finalMessages, updatedAt: now() })); setLoading(true); let pending = ""; let frame = null;
    const flush = () => { if (frame !== null) { cancelAnimationFrame(frame); frame = null; } if (!pending) return; const text = pending; pending = ""; patchMessage(targetSession.id, assistantId, (m) => ({ ...m, content: m.content + text })); finalMessages = finalMessages.map((m) => m.id === assistantId ? { ...m, content: m.content + text } : m); };
    const schedule = () => { if (frame === null) frame = requestAnimationFrame(flush); };
    try {
    await streamChat({ sessionId: targetSession.id, message: toApiMessage(userMessage).content, mode: targetSession.mode, model: sessionPatch.model || targetSession.model, systemPrompt: targetSession.systemPrompt, messages: [...baseMessages, userMessage].map(toApiMessage), useRag: useRag || targetSession.type === "project" || Boolean(targetSession.projectId), options: modelOptions, signal: controller.signal, onRagSources: (sources) => { const ragSources = sources.slice(0, 20); patchMessage(targetSession.id, assistantId, (m) => ({ ...m, ragSources })); finalMessages = finalMessages.map((m) => m.id === assistantId ? { ...m, ragSources } : m); }, onChunk: (chunk) => { pending += chunk; schedule(); } });
      flush();
      if (!baseMessages.length && finalMessages.length >= 2) generateChatTitle(finalMessages).then((title) => { if (title && title !== "New Chat") patchSession(targetSession.id, (s) => ({ ...s, title })); });
    } catch (error) {
      flush();
      if (!isAbortError(error) && !controller.signal.aborted) { finalMessages = finalMessages.filter((m) => m.id !== assistantId); patchSession(targetSession.id, (s) => ({ ...s, messages: s.messages.filter((m) => m.id !== assistantId) })); setNotice?.({ severity: "error", message: error instanceof ChatApiError ? error.message : "发生未知错误，请查看控制台。" }); } else if (!finalMessages.find((m) => m.id === assistantId)?.content.trim()) { finalMessages = finalMessages.filter((m) => m.id !== assistantId); patchSession(targetSession.id, (s) => ({ ...s, messages: s.messages.filter((m) => m.id !== assistantId) })); }
    } finally { const sync = planMessageSync(previousCount, baseMessages, finalMessages); await syncSessionMessages(targetSession.id, sync.messages, { method: sync.method }).catch(console.error); if (abortRef.current === controller) abortRef.current = null; setLoading(false); }
  };
  const sendMessage = async (messageOverride) => {
    const text = typeof messageOverride === "string" ? messageOverride.trim() : input.trim();
    // Wait until the session history has loaded so a new turn never builds on an empty list.
    if ((!text && !attachedFile) || loading || !activeSession || !activeSession.messagesLoaded || abortRef.current) return;
    const model = resolveModel();
    const user = { id: id(), role: "user", content: text || "请帮我分析这个文件。", file: typeof messageOverride === "string" ? undefined : attachedFile?.name, fileContent: typeof messageOverride === "string" ? undefined : attachedFile?.content, imageBase64: typeof messageOverride === "string" ? undefined : attachedFile?.imageBase64, mimeType: typeof messageOverride === "string" ? undefined : attachedFile?.mimeType, createdAt: now() };
    setInput(""); setAttachedFile(null);
    const title = user.content.slice(0, 12).trim() || "New Chat";
    if (activeSession.type === "project" && createSession) {
      const subsession = await createSession("chat", { projectId: activeSession.id, model, mode: activeSession.mode, title });
      await generate({ targetSession: subsession, baseMessages: [], userMessage: user, sessionPatch: { model, title } });
      return;
    }
    await generate({ baseMessages: activeSession.messages, userMessage: user, sessionPatch: { model, title: activeSession.messages.length ? activeSession.title : title } });
  };
  const editMessage = async (index, content) => { if (!content.trim() || loading || !activeSession) return; const original = activeSession.messages[index]; if (!original || original.role !== "user") return; await generate({ baseMessages: activeSession.messages.slice(0, index), userMessage: { ...original, id: id(), content: content.trim(), createdAt: now() } }); };
  const regenerate = (index) => { const target = activeSession.messages[index]?.role === "user" ? index : index - 1; const user = activeSession.messages[target]; if (user?.role === "user") editMessage(target, user.content); };
  return { input, setInput, loading, attachedFile, setAttachedFile, useRag, setUseRag, sendMessage, editMessage, regenerate, stop, abortRef };
}
