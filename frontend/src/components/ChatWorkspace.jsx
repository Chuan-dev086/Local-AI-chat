import { useEffect, useRef, useState } from "react";
import { Alert, Box, Button, Card, CardContent, IconButton, Typography } from "@mui/material";
import { Delete, InsertDriveFileOutlined } from "@mui/icons-material";
import ChatHeader from "./ChatHeader";
import MessageList from "./MessageList";
import ChatInput from "./ChatInput";
import { processImageFile } from "../utils/imageFile";

export default function ChatWorkspace(props) {
  const { activeSession, loading, theme, themeStyles, models, modelOptions, onUpdateModelOption, onResetModelOptions, customPrompts, notice, setNotice, toggleSidebar, onToggleTheme, onRenameSession, isRenaming, setIsRenaming, input, setInput, attachedFile, setAttachedFile, onSendMessage, onStop, onModelChange, onModeChange, onOpenSystemPrompt, onClearChat, onSelectPromptTemplate, onOpenPromptManager, useRag, onToggleRag, onEditMessage, onRegenerate, onExplainCode, documents = [], filesLoading = false, deletingSource, onOpenFiles, onDeleteDocument } = props;
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragCounter = useRef(0);
  const area = useRef(null);
  const end = useRef(null);
  const nearBottom = useRef(true);
  const isProject = activeSession?.type === "project";
  const isProjectEmpty = isProject && !activeSession.messages.length;

  useEffect(() => { if (nearBottom.current) end.current?.scrollIntoView({ behavior: loading ? "auto" : "smooth", block: "end" }); }, [activeSession?.messages, loading]);
  useEffect(() => {
    const key = (event) => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") event.preventDefault(); if (event.key === "Escape" && loading) onStop(); };
    window.addEventListener("keydown", key, { capture: true });
    return () => window.removeEventListener("keydown", key, { capture: true });
  }, [loading, onStop]);
  if (!activeSession) return null;

  const drop = (event) => {
    if (!event.dataTransfer?.types?.includes("Files") || loading) return;
    event.preventDefault();
    const files = Array.from(event.dataTransfer.files || []);
    if (files.length !== 1) { setNotice({ severity: "error", message: "Only one image can be attached at a time." }); return; }
    processImageFile(files[0], setAttachedFile, (message) => setNotice({ severity: "error", message }));
    setDragging(false); dragCounter.current = 0;
  };
  const composer = <div style={themeStyles.inputArea}><div style={themeStyles.inputInner}><ChatInput input={input} loading={loading} activeSession={activeSession} theme={theme} inputPlaceholder={isProjectEmpty ? `New session in ${activeSession.title}` : undefined} attachedFile={attachedFile} models={models} modelOptions={modelOptions} onUpdateModelOption={onUpdateModelOption} onResetModelOptions={onResetModelOptions} customPrompts={customPrompts} onAttachFile={setAttachedFile} onRemoveFile={() => setAttachedFile(null)} onInputChange={setInput} onSendMessage={onSendMessage} onStop={onStop} onModelChange={onModelChange} onModeChange={onModeChange} onRenameSession={() => {}} onOpenSystemPrompt={onOpenSystemPrompt} onClearChat={onClearChat} onSelectPromptTemplate={onSelectPromptTemplate} onOpenPromptManager={onOpenPromptManager} onError={(message) => setNotice({ severity: "error", message })} useRag={useRag || isProject} onToggleRag={onToggleRag} /></div></div>;

  const projectCardSx = {
    bgcolor: theme === "dark" ? "rgba(255, 255, 255, 0.04)" : "background.paper",
    borderColor: theme === "dark" ? "rgba(255, 255, 255, 0.08)" : "rgba(15, 23, 42, 0.12)",
    borderRadius: 3,
  };
  const projectPanel = <Box sx={{ width: "100%", display: "flex", flexDirection: "column", gap: 2 }}>
    <Card variant="outlined" sx={projectCardSx}><CardContent>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 1 }}><Typography variant="h6" color="text.primary">Instructions</Typography><Button size="small" onClick={onOpenSystemPrompt}>{activeSession.systemPrompt ? "Edit" : "Add"}</Button></Box>
      <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{activeSession.systemPrompt || "Add project specific instructions to guide every conversation."}</Typography>
    </CardContent></Card>
    <Card variant="outlined" sx={projectCardSx}><CardContent>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 1 }}><Typography variant="h6" color="text.primary">Files{!isProjectEmpty && ` (${documents.length})`}</Typography><Button size="small" onClick={onOpenFiles}>Add</Button></Box>
      {filesLoading && !documents.length ? <Typography variant="body2" color="text.secondary">Loading files…</Typography> : documents.map((document) => <Box key={document.source} sx={{ display: "flex", alignItems: "center", gap: 1, py: .75 }}><InsertDriveFileOutlined fontSize="small" color="action" /><Box sx={{ minWidth: 0, flex: 1 }}><Typography variant="body2" noWrap title={document.displayName}>{document.displayName}</Typography><Typography variant="caption" color="text.secondary">{document.chunkCount} chunks indexed</Typography></Box><IconButton size="small" aria-label={`Delete ${document.displayName}`} disabled={deletingSource === document.source} onClick={() => onDeleteDocument(document.source)}><Delete fontSize="small" /></IconButton></Box>)}
      {!documents.length && !filesLoading && <Typography variant="body2" color="text.secondary">No files yet. Add PDF, Markdown, TXT, or CSV files.</Typography>}
    </CardContent></Card>
  </Box>;

  return <div style={{ ...themeStyles.mainContent, position: "relative", minWidth: 0 }} onDragEnter={(event) => { if (event.dataTransfer?.types?.includes("Files")) { event.preventDefault(); if (++dragCounter.current === 1) setDragging(true); } }} onDragOver={(event) => { if (event.dataTransfer?.types?.includes("Files")) { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; } }} onDragLeave={() => { if (--dragCounter.current <= 0) { dragCounter.current = 0; setDragging(false); } }} onDrop={drop}>
    {dragging && <Box sx={{ position: "absolute", inset: 0, zIndex: 100, background: theme === "dark" ? "rgba(15,23,42,.88)" : "rgba(255,255,255,.88)", border: "2px dashed #4f46e5", display: "grid", placeItems: "center", pointerEvents: "none", color: "primary.main", fontSize: 24 }}>Drop image to attach</Box>}
    {notice && <Alert severity={notice.severity} onClose={() => setNotice(null)} sx={{ m: 1, mb: 0 }}>{notice.message}</Alert>}
    {isProject && !isProjectEmpty && <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", px: 3, pt: 1.5, color: "text.secondary", fontSize: 13 }}><span>Projects / <strong style={{ color: "inherit" }}>{activeSession.title}</strong></span><Box sx={{ display: "flex", gap: 1 }}><Button size="small" onClick={onOpenSystemPrompt}>Instructions</Button><Button size="small" onClick={onOpenFiles}>Files ({documents.length})</Button></Box></Box>}
    <ChatHeader activeSession={activeSession} showTitle={!isProjectEmpty} showProjectInstructions={!isProjectEmpty} loading={loading} theme={theme} onToggleSidebar={toggleSidebar} onRenameSession={onRenameSession} onToggleTheme={onToggleTheme} isRenaming={isRenaming} setIsRenaming={setIsRenaming} />
    {isProjectEmpty ? <Box sx={{ flex: 1, minHeight: 0, overflow: "auto", px: { xs: 2, md: 3 }, py: { xs: 2, md: 4 } }}>
      <Box sx={{ width: "100%", maxWidth: 1040, mx: "auto" }}>
        <Box sx={{ mb: { xs: 3, md: 4 } }}><Typography variant="h4" color="text.primary" sx={{ mb: 0.5, fontWeight: 700 }}>{activeSession.title}</Typography><Typography color="text.secondary">{activeSession.description || "A focused workspace for this project."}</Typography></Box>
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "minmax(0, 65fr) minmax(280px, 35fr)" }, alignItems: "start", gap: { xs: 2, md: 3 } }}>
          <Box sx={{ minWidth: 0 }}>
            {composer}
          </Box>
          {projectPanel}
        </Box>
      </Box>
    </Box> : <><div ref={area} style={{ ...themeStyles.messagesArea, flex: 1 }} onScroll={(event) => { const distance = event.currentTarget.scrollHeight - event.currentTarget.scrollTop - event.currentTarget.clientHeight; nearBottom.current = distance <= 150; setShowScrollBottom(distance > 300); }}><div style={themeStyles.messagesInner}><MessageList activeSession={activeSession} loading={loading} chatEndRef={end} theme={theme} onEditMessage={onEditMessage} onRegenerate={onRegenerate} onStop={onStop} onExplainCode={onExplainCode} /></div></div>{showScrollBottom && <button type="button" onClick={() => area.current?.scrollTo({ top: area.current.scrollHeight, behavior: "smooth" })} style={{ position: "absolute", bottom: 120, right: "calc(50% - 410px)", width: 36, height: 36, borderRadius: "50%" }}>↓</button>}{composer}</>}
  </div>;
}
