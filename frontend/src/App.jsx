import { useMemo, useRef, useState } from "react";
import { ThemeProvider, createTheme } from "@mui/material";
import Sidebar from "./components/Sidebar";
import ChatWorkspace from "./components/ChatWorkspace";
import SystemPromptDialog from "./components/SystemPromptDialog";
import PromptManagerDialog from "./components/PromptManagerDialog";
import KnowledgeBaseDialog from "./components/KnowledgeBaseDialog";
import { getThemeStyles } from "./theme/theme";
import { requestJson } from "./api/chatApi";
import { useCustomPrompts } from "./hooks/useCustomPrompts";
import { useSessions } from "./hooks/useSessions";
import { useAppSettings } from "./hooks/useAppSettings";
import { useChatStream } from "./hooks/useChatStream";
import { useRagDocuments } from "./hooks/useRagDocuments";

function App() {
  const [notice, setNotice] = useState(null);
  const [systemPromptOpen, setSystemPromptOpen] = useState(false);
  const [projectInstructionsOpen, setProjectInstructionsOpen] = useState(false);
  const [promptManagerOpen, setPromptManagerOpen] = useState(false);
  const [knowledgeBaseOpen, setKnowledgeBaseOpen] = useState(false);
  const [isRenaming, setIsRenaming] = useState(false);
  const searchInputRef = useRef(null);
  const prompts = useCustomPrompts();
  const sessions = useSessions({ setNotice });
  const settings = useAppSettings({ activeSession: sessions.activeSession, patchSession: sessions.patchSession, setNotice });
  const chat = useChatStream({ activeSession: sessions.activeSession, models: settings.models, modelOptions: settings.modelOptions, patchSession: sessions.patchSession, patchMessage: sessions.patchMessage, setNotice });
  const ragDocuments = useRagDocuments({ sessionId: sessions.activeSession?.id, setNotice });
  const themeStyles = getThemeStyles(settings.theme);
  const muiTheme = useMemo(() => createTheme({ palette: { mode: settings.theme, primary: { main: "#4f46e5" } } }), [settings.theme]);
  const updatePrompt = (text) => { sessions.patchSession(sessions.activeSession.id, (s) => ({ ...s, systemPrompt: text, updatedAt: new Date().toISOString() })); requestJson(`/sessions/${sessions.activeSession.id}`, { method: "PATCH", body: JSON.stringify({ systemPrompt: text }) }).catch(console.error); };
  const updateProjectInstructions = (text) => { sessions.patchSession(sessions.activeSession.id, (s) => ({ ...s, systemInstruction: text, updatedAt: new Date().toISOString() })); requestJson(`/sessions/${sessions.activeSession.id}`, { method: "PATCH", body: JSON.stringify({ systemInstruction: text }) }).catch(console.error); };
  const upload = async (file) => { try { setNotice({ severity: "info", message: `Processing ${file.name}...` }); await ragDocuments.upload(file); } catch (error) { setNotice({ severity: "error", message: error.message || "Upload failed" }); throw error; } };
  const explainCode = (code, language) => chat.sendMessage(`Please explain the following ${language || "code"} step by step:\n\n\`\`\`${language || ""}\n${code}\n\`\`\``);
  if (!sessions.chatStorageReady) return <main style={themeStyles.page}>Loading chats from MongoDB…</main>;
  return <ThemeProvider theme={muiTheme}><main style={themeStyles.page}><section style={themeStyles.container}>
    <Sidebar sessions={sessions.sessions} activeSessionId={sessions.activeSessionId} loading={chat.loading} theme={settings.theme} collapsed={settings.sidebarCollapsed} onNewChat={() => sessions.createSession().catch((e) => setNotice({ severity: "error", message: e.message }))} onSelectSession={sessions.selectSession} onDeleteSession={(e, id) => sessions.deleteSession(id).catch((x) => setNotice({ severity: "error", message: x.message }))} onRenameSession={(id, title) => sessions.renameSession(id, title).catch((e) => setNotice({ severity: "error", message: e.message }))} onTogglePin={(id, pin) => sessions.togglePin(id, pin).catch((e) => setNotice({ severity: "error", message: e.message }))} onClearAllChats={() => sessions.clearAll().catch((e) => setNotice({ severity: "error", message: e.message }))} searchInputRef={searchInputRef} onUploadDocument={upload} onOpenKnowledgeBase={() => { setKnowledgeBaseOpen(true); ragDocuments.loadDocuments(); }} />
    <ChatWorkspace activeSession={sessions.activeSession} loading={chat.loading} theme={settings.theme} themeStyles={themeStyles} models={settings.models} modelOptions={settings.modelOptions} onUpdateModelOption={settings.updateModelOption} onResetModelOptions={settings.resetModelOptions} customPrompts={prompts.prompts} notice={notice} setNotice={setNotice} toggleSidebar={settings.toggleSidebar} onToggleTheme={settings.toggleTheme} onRenameSession={(id, title) => sessions.renameSession(id, title)} isRenaming={isRenaming} setIsRenaming={setIsRenaming} onOpenProjectInstructions={() => setProjectInstructionsOpen(true)} input={chat.input} setInput={chat.setInput} attachedFile={chat.attachedFile} setAttachedFile={chat.setAttachedFile} onSendMessage={chat.sendMessage} onStop={chat.stop} onModelChange={settings.handleModelChange} onModeChange={settings.handleModeChange} onOpenSystemPrompt={() => setSystemPromptOpen(true)} onClearChat={() => sessions.clearChat(sessions.activeSession.id)} onSelectPromptTemplate={updatePrompt} onOpenPromptManager={() => setPromptManagerOpen(true)} useRag={chat.useRag} onToggleRag={() => chat.setUseRag((v) => !v)} onEditMessage={chat.editMessage} onRegenerate={chat.regenerate} onExplainCode={explainCode} />
    <SystemPromptDialog open={systemPromptOpen} initialValue={sessions.activeSession?.systemPrompt || ""} mode={sessions.activeSession?.mode || "chat"} theme={settings.theme} onClose={() => setSystemPromptOpen(false)} onSave={updatePrompt} onSaveAsTemplate={prompts.addPrompt} />
    <SystemPromptDialog open={projectInstructionsOpen} initialValue={sessions.activeSession?.systemInstruction || ""} mode={sessions.activeSession?.mode || "chat"} theme={settings.theme} title="Project Instructions" onClose={() => setProjectInstructionsOpen(false)} onSave={updateProjectInstructions} />
    <PromptManagerDialog open={promptManagerOpen} theme={settings.theme} customPrompts={prompts.prompts} onAdd={prompts.addPrompt} onUpdate={prompts.updatePrompt} onDelete={prompts.deletePrompt} onClose={() => setPromptManagerOpen(false)} />
    <KnowledgeBaseDialog open={knowledgeBaseOpen} onClose={() => setKnowledgeBaseOpen(false)} documents={ragDocuments.documents} loading={ragDocuments.isLoadingDocuments || ragDocuments.isUploading} deletingSource={ragDocuments.isDeletingSource} onDelete={(source) => ragDocuments.removeDocument(source).catch((e) => setNotice({ severity: "error", message: e.message }))} onUpload={upload} />
  </section></main></ThemeProvider>;
}
export default App;
