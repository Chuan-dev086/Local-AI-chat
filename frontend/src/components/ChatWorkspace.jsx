import { useEffect, useRef, useState } from "react";
import { Alert } from "@mui/material";
import { CloudUpload } from "@mui/icons-material";
import ChatHeader from "./ChatHeader";
import MessageList from "./MessageList";
import ChatInput from "./ChatInput";
import { processImageFile } from "../utils/imageFile";

export default function ChatWorkspace({ activeSession, loading, theme, themeStyles, models, customPrompts, notice, setNotice, toggleSidebar, onToggleTheme, onRenameSession, isRenaming, setIsRenaming, input, setInput, attachedFile, setAttachedFile, onSendMessage, onStop, onModelChange, onModeChange, onOpenSystemPrompt, onClearChat, onSelectPromptTemplate, onOpenPromptManager, useRag, onToggleRag, onEditMessage, onRegenerate }) {
  const [showScrollBottom, setShowScrollBottom] = useState(false); const [dragging, setDragging] = useState(false); const dragCounter = useRef(0); const area = useRef(null); const end = useRef(null); const nearBottom = useRef(true);
  useEffect(() => { if (nearBottom.current) end.current?.scrollIntoView({ behavior: loading ? "auto" : "smooth", block: "end" }); }, [activeSession?.messages, loading]);
  useEffect(() => { const key = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") e.preventDefault(); if (e.key === "Escape" && loading) onStop(); }; window.addEventListener("keydown", key, { capture: true }); return () => window.removeEventListener("keydown", key, { capture: true }); }, [loading, onStop]);
  const drop = (e) => { if (!e.dataTransfer?.types?.includes("Files") || loading) return; e.preventDefault(); const files = Array.from(e.dataTransfer.files || []); if (files.length !== 1) { setNotice({ severity: "error", message: "仅支持单张图片上传，请勿同时拖入多个文件。" }); return; } processImageFile(files[0], setAttachedFile, (message) => setNotice({ severity: "error", message })); setDragging(false); dragCounter.current = 0; };
  if (!activeSession) return null;
  return <div style={{ ...themeStyles.mainContent, position: "relative" }} onDragEnter={(e) => { if (e.dataTransfer?.types?.includes("Files")) { e.preventDefault(); if (++dragCounter.current === 1) setDragging(true); } }} onDragOver={(e) => { if (e.dataTransfer?.types?.includes("Files")) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } }} onDragLeave={() => { if (--dragCounter.current <= 0) { dragCounter.current = 0; setDragging(false); } }} onDrop={drop}>
    {dragging && <div style={{ position: "absolute", inset: 0, zIndex: 100, background: theme === "dark" ? "rgba(15,23,42,.88)" : "rgba(255,255,255,.88)", border: "2px dashed #4f46e5", display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none" }}><CloudUpload sx={{ fontSize: 52, color: "#4f46e5" }} /></div>}
    {notice && <Alert severity={notice.severity} onClose={() => setNotice(null)} sx={{ m: 1, mb: 0 }}>{notice.message}</Alert>}
    <ChatHeader activeSession={activeSession} loading={loading} theme={theme} onToggleSidebar={toggleSidebar} onRenameSession={onRenameSession} onToggleTheme={onToggleTheme} isRenaming={isRenaming} setIsRenaming={setIsRenaming} />
    <div ref={area} style={themeStyles.messagesArea} onScroll={(e) => { const d = e.currentTarget.scrollHeight - e.currentTarget.scrollTop - e.currentTarget.clientHeight; nearBottom.current = d <= 150; setShowScrollBottom(d > 300); }}><div style={themeStyles.messagesInner}><MessageList activeSession={activeSession} loading={loading} chatEndRef={end} theme={theme} onEditMessage={onEditMessage} onRegenerate={onRegenerate} onStop={onStop} /></div></div>
    {showScrollBottom && <button type="button" onClick={() => area.current?.scrollTo({ top: area.current.scrollHeight, behavior: "smooth" })} style={{ position: "absolute", bottom: 120, right: "calc(50% - 410px)", width: 36, height: 36, borderRadius: "50%" }}>↓</button>}
    <div style={themeStyles.inputArea}><div style={themeStyles.inputInner}><ChatInput input={input} loading={loading} activeSession={activeSession} theme={theme} attachedFile={attachedFile} models={models} customPrompts={customPrompts} onAttachFile={setAttachedFile} onRemoveFile={() => setAttachedFile(null)} onInputChange={setInput} onSendMessage={onSendMessage} onStop={onStop} onModelChange={onModelChange} onModeChange={onModeChange} onRenameSession={() => {}} onOpenSystemPrompt={onOpenSystemPrompt} onClearChat={onClearChat} onSelectPromptTemplate={onSelectPromptTemplate} onOpenPromptManager={onOpenPromptManager} onError={(message) => setNotice({ severity: "error", message })} useRag={useRag} onToggleRag={onToggleRag} /></div></div>
  </div>;
}
