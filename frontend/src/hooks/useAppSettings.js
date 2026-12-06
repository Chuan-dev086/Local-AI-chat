import { useEffect, useState } from "react";
import { fetchModels, requestJson, isAbortError } from "../api/chatApi";

const THEME_KEY = "local_ai_chat_theme";
const SIDEBAR_KEY = "local_ai_chat_sidebar_collapsed";
export const DEFAULT_MODELS = { chat: "llama3.2:3b", code: "qwen3:4b-instruct-2507-q4_K_M" };
export const DEFAULT_RAG_MODEL = "qwen3:4b-instruct-2507-q4_K_M";
export function useAppSettings({ activeSession, patchSession, setNotice } = {}) {
  const [theme, setTheme] = useState(() => { try { return ["dark", "light"].includes(localStorage.getItem(THEME_KEY)) ? localStorage.getItem(THEME_KEY) : "light"; } catch { return "light"; } });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => { try { return localStorage.getItem(SIDEBAR_KEY) === "true"; } catch { return false; } });
  const [models, setModels] = useState([]);
  useEffect(() => { try { localStorage.setItem(THEME_KEY, theme); } catch (error) { console.error("Failed to save theme:", error); } }, [theme]);
  useEffect(() => { try { localStorage.setItem(SIDEBAR_KEY, String(sidebarCollapsed)); } catch (error) { console.error("Failed to save sidebar state:", error); } }, [sidebarCollapsed]);
  useEffect(() => { const controller = new AbortController(); fetchModels({ signal: controller.signal }).then(setModels).catch((e) => { if (!controller.signal.aborted && !isAbortError(e)) console.error("Failed to fetch model list:", e); }); return () => controller.abort(); }, []);
  const toggleTheme = () => setTheme((v) => v === "light" ? "dark" : "light");
  const toggleSidebar = () => setSidebarCollapsed((v) => !v);
  const handleModelChange = async (event) => { const model = event.target.value; try { await requestJson(`/sessions/${activeSession.id}`, { method: "PATCH", body: JSON.stringify({ model }) }); } catch (e) { setNotice?.({ severity: "error", message: e.message }); return; } patchSession(activeSession.id, (s) => ({ ...s, model, updatedAt: new Date().toISOString() })); };
  const handleModeChange = async (event) => { const mode = event.target.value; const oldDefault = DEFAULT_MODELS[activeSession.mode]; const model = !activeSession.model || activeSession.model === oldDefault ? DEFAULT_MODELS[mode] : activeSession.model; try { await requestJson(`/sessions/${activeSession.id}`, { method: "PATCH", body: JSON.stringify({ mode, model }) }); } catch (e) { setNotice?.({ severity: "error", message: e.message }); return; } patchSession(activeSession.id, (s) => ({ ...s, mode, model, updatedAt: new Date().toISOString() })); };
  return { theme, setTheme, sidebarCollapsed, setSidebarCollapsed, models, toggleTheme, toggleSidebar, handleModelChange, handleModeChange };
}
