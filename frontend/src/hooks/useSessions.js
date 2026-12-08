import { useCallback, useEffect, useMemo, useState } from "react";
import { API_BASE, fetchSessionMessages, requestJson, syncSessionMessages } from "../api/chatApi";

const DEFAULT_MODELS = {
  chat: "llama3.2:3b",
  code: "qwen3:4b-instruct-2507-q4_K_M",
};
const nowIso = () => new Date().toISOString();
const id = (prefix) =>
  `${prefix}_${globalThis.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}`}`;
const sortSessions = (items) =>
  [...(Array.isArray(items) ? items : [])].sort(
    (a, b) =>
      Boolean(b.isPinned) - Boolean(a.isPinned) ||
      new Date(b.updatedAt) - new Date(a.updatedAt),
  );
const createNewSession = (mode = "chat", type = "chat") => ({
  id: id("session"),
  title: type === "project" ? "New Project" : "New Chat",
  mode,
  type,
  model: DEFAULT_MODELS[mode] || DEFAULT_MODELS.chat,
    systemPrompt: "",
    systemInstruction: "",
  messages: [],
  // Brand-new sessions have no server history to fetch.
  messagesLoaded: true,
  isPinned: false,
  createdAt: nowIso(),
  updatedAt: nowIso(),
});
const normalizeMessage = (raw) => {
  if (!raw || !["user", "assistant"].includes(raw.role)) return null;
  const content = typeof raw.content === "string" ? raw.content : "";
  if (raw.role === "assistant" && !content) return null;
  return {
    ...raw,
    id: typeof raw.id === "string" && raw.id ? raw.id : id("msg"),
    content,
  };
};
const normalizeSession = (raw) => {
  if (!raw || typeof raw !== "object") return null;
  const mode = raw.mode === "code" ? "code" : "chat";
  return {
    ...raw,
    id: raw.id || id("session"),
    title: raw.title?.trim() || "New Chat",
    mode,
    type: raw.type === "project" ? "project" : "chat",
    model: raw.model || DEFAULT_MODELS[mode],
    systemPrompt: typeof raw.systemPrompt === "string" ? raw.systemPrompt : "",
    systemInstruction: typeof raw.systemInstruction === "string" ? raw.systemInstruction : "",
    messages: Array.isArray(raw.messages)
      ? raw.messages.map(normalizeMessage).filter(Boolean)
      : [],
    // The session list carries no messages; they are loaded on first open.
    messagesLoaded: Boolean(raw.messagesLoaded),
    isPinned: Boolean(raw.isPinned),
    createdAt: raw.createdAt || nowIso(),
    updatedAt: raw.updatedAt || nowIso(),
  };
};

export function useSessions({ setNotice } = {}) {
  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [chatStorageReady, setChatStorageReady] = useState(false);
  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) || sessions[0],
    [sessions, activeSessionId],
  );
  const patchSession = useCallback(
    (sessionId, updater) =>
      setSessions((prev) =>
        sortSessions(prev.map((s) => (s.id === sessionId ? updater(s) : s))),
      ),
    [],
  );
  const patchMessage = useCallback(
    (sessionId, messageId, updater) =>
      patchSession(sessionId, (s) => ({
        ...s,
        messages: s.messages.map((m) => (m.id === messageId ? updater(m) : m)),
      })),
    [patchSession],
  );

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_BASE}/sessions`)
      .then((res) => {
        if (!res.ok) throw new Error("Failed to fetch sessions from server.");
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        const loaded = sortSessions(
          (data.sessions || []).map(normalizeSession).filter(Boolean),
        );
        const list = loaded.length ? loaded : [createNewSession()];
        setSessions(list);
        setActiveSessionId(list[0].id);
        setChatStorageReady(true);
        if (!loaded.length)
          requestJson("/sessions", {
            method: "POST",
            body: JSON.stringify(list[0]),
          }).catch(console.error);
      })
      .catch((error) => {
        if (cancelled) return;
        setNotice?.({
          severity: "error",
          message: "无法连接到后端数据库，请确认后端服务已启动。",
        });
        const fallback = createNewSession();
        setSessions([fallback]);
        setActiveSessionId(fallback.id);
        setChatStorageReady(true);
        console.warn(error);
      });
    return () => {
      cancelled = true;
    };
  }, [setNotice]);

  // Lazily load the active session's messages once. The loaded list stays on the
  // session object in state, so switching back to it never re-fetches.
  const activeNeedsMessages = Boolean(activeSession && !activeSession.messagesLoaded);
  const activeId = activeSession?.id;
  useEffect(() => {
    if (!activeNeedsMessages) return undefined;
    const controller = new AbortController();
    fetchSessionMessages(activeId, { signal: controller.signal })
      .then((messages) =>
        patchSession(activeId, (s) =>
          s.messagesLoaded
            ? s
            : { ...s, messages: messages.map(normalizeMessage).filter(Boolean), messagesLoaded: true },
        ),
      )
      .catch((error) => {
        if (controller.signal.aborted) return;
        console.error(error);
        setNotice?.({ severity: "error", message: "Failed to load messages for this chat." });
      });
    return () => controller.abort();
  }, [activeId, activeNeedsMessages, patchSession, setNotice]);

  const createSession = useCallback(async (type = "chat", extra = {}) => {
    const base = createNewSession("chat", type === "project" ? "project" : "chat");
    const session = { ...base, ...extra };
    await requestJson("/sessions", {
      method: "POST",
      body: JSON.stringify(session),
    });
    setSessions((prev) => sortSessions([session, ...prev]));
    setActiveSessionId(session.id);
    return session;
  }, []);
  const selectSession = useCallback(
    (sessionId) => setActiveSessionId(sessionId),
    [],
  );
  const renameSession = useCallback(
    async (sessionId, title) => {
      await requestJson(`/sessions/${sessionId}`, {
        method: "PATCH",
        body: JSON.stringify({ title }),
      });
      patchSession(sessionId, (s) => ({ ...s, title, updatedAt: nowIso() }));
    },
    [patchSession],
  );
  const deleteSession = useCallback(
    async (sessionId) => {
      await requestJson(`/sessions/${sessionId}`, { method: "DELETE" });
      const remaining = sessions.filter((s) => s.id !== sessionId && s.projectId !== sessionId);
      if (!remaining.length) {
        const fresh = createNewSession();
        setSessions([fresh]);
        setActiveSessionId(fresh.id);
        requestJson("/sessions", {
          method: "POST",
          body: JSON.stringify(fresh),
        }).catch(console.error);
      } else {
        setSessions(sortSessions(remaining));
        if (activeSessionId === sessionId) setActiveSessionId(remaining[0].id);
      }
    },
    [sessions, activeSessionId],
  );
  const togglePin = useCallback(
    async (sessionId, isPinned) => {
      await requestJson(`/sessions/${sessionId}/pin`, {
        method: "PATCH",
        body: JSON.stringify({ isPinned }),
      });
      patchSession(sessionId, (s) => ({ ...s, isPinned }));
    },
    [patchSession],
  );
  const clearChat = useCallback(
    async (sessionId) => {
      patchSession(sessionId, (s) => ({
        ...s,
        title: "New Chat",
        messages: [],
        updatedAt: nowIso(),
      }));
      await Promise.all([
        syncSessionMessages(sessionId, []),
        requestJson(`/sessions/${sessionId}`, {
          method: "PATCH",
          body: JSON.stringify({ title: "New Chat" }),
        }),
      ]);
    },
    [patchSession],
  );
  const clearAll = useCallback(async () => {
    await requestJson("/sessions", { method: "DELETE" });
    const fresh = createNewSession();
    await requestJson("/sessions", {
      method: "POST",
      body: JSON.stringify(fresh),
    });
    setSessions([fresh]);
    setActiveSessionId(fresh.id);
  }, []);
  return {
    sessions,
    activeSession,
    activeSessionId,
    chatStorageReady,
    setActiveSessionId,
    setSessions,
    patchSession,
    patchMessage,
    createSession,
    selectSession,
    renameSession,
    deleteSession,
    togglePin,
    clearChat,
    clearAll,
  };
}
