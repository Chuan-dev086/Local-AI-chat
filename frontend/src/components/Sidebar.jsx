import { useEffect, useMemo, useRef, useState } from "react";
import { Box, Button, IconButton, InputAdornment, TextField, Typography } from "@mui/material";
import { PushPin, PushPinOutlined, Search } from "@mui/icons-material";
import { getSidebarStyles, getThemeStyles } from "../theme/theme";
import { searchSessions } from "../api/chatApi";

const SEARCH_DEBOUNCE_MS = 300;

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function HighlightText({ text, highlight, isDark }) {
  if (!highlight.trim()) return <span>{text}</span>;
  return <span>{text.split(new RegExp(`(${escapeRegExp(highlight)})`, "gi")).map((part, index) => part.toLowerCase() === highlight.toLowerCase() ? <span key={index} style={{ background: isDark ? "#854d0e" : "#fef08a", color: isDark ? "#fef08a" : "#854d0e" }}>{part}</span> : part)}</span>;
}

export default function Sidebar({ sessions, activeSessionId, loading, theme, collapsed, onNewChat, onNewProject, onSelectSession, onDeleteSession, onRenameSession, onTogglePin, onClearAllChats, searchInputRef }) {
  const styles = getSidebarStyles(theme, collapsed);
  const { colors, isDark } = getThemeStyles(theme);
  const [searchQuery, setSearchQuery] = useState("");
  const [editingSessionId, setEditingSessionId] = useState(null);
  const [editingTitle, setEditingTitle] = useState("");
  const renameInputRef = useRef(null);
  // Server-side search results keyed by session id, for the query they answer.
  const [searchResult, setSearchResult] = useState({ query: "", hits: new Map() });
  const trimmedQuery = searchQuery.trim();

  // Debounce typing, then ask the backend; abort stale requests.
  useEffect(() => {
    if (!trimmedQuery) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      searchSessions(trimmedQuery, { signal: controller.signal })
        .then((hits) => setSearchResult({ query: trimmedQuery, hits: new Map(hits.map((hit) => [hit.id, hit.matchedMessages || []])) }))
        .catch((error) => { if (!controller.signal.aborted) console.error("Search failed:", error); });
    }, SEARCH_DEBOUNCE_MS);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [trimmedQuery]);

  const filtered = useMemo(() => {
    if (!trimmedQuery) return sessions.map((session) => ({ ...session, matchedMessages: [] }));
    // Until results for this exact query arrive, fall back to a local title match.
    if (searchResult.query !== trimmedQuery) {
      const query = trimmedQuery.toLowerCase();
      return sessions.filter((session) => session.title.toLowerCase().includes(query)).map((session) => ({ ...session, matchedMessages: [] }));
    }
    return sessions.filter((session) => searchResult.hits.has(session.id)).map((session) => ({ ...session, matchedMessages: searchResult.hits.get(session.id) }));
  }, [sessions, trimmedQuery, searchResult]);

  const renderSession = (session) => {
    const isActive = session.id === activeSessionId;
    const isPinned = Boolean(session.isPinned);
    const finishRename = () => {
      const title = editingTitle.trim();
      setEditingSessionId(null);
      if (title && title !== session.title) onRenameSession?.(session.id, title);
    };
    return <div key={session.id} style={{ marginBottom: 6 }}>
      <div role="button" tabIndex={0} onClick={() => onSelectSession(session.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") onSelectSession(session.id); }} style={styles.sessionItem(isActive, loading)}>
        {editingSessionId === session.id ? <TextField inputRef={renameInputRef} value={editingTitle} onChange={(event) => setEditingTitle(event.target.value)} onClick={(event) => event.stopPropagation()} onBlur={finishRename} onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Enter") finishRename(); if (event.key === "Escape") setEditingSessionId(null); }} size="small" inputProps={{ "aria-label": `Rename ${session.title}` }} sx={{ flex: 1, minWidth: 0 }} /> : <span title={session.title} style={styles.sessionTitle(isActive)} onDoubleClick={(event) => { event.stopPropagation(); setEditingSessionId(session.id); setEditingTitle(session.title); requestAnimationFrame(() => { renameInputRef.current?.focus(); renameInputRef.current?.select(); }); }}><HighlightText text={session.title} highlight={searchQuery} isDark={isDark} /></span>}
        <IconButton size="small" aria-label={isPinned ? "Unpin" : "Pin"} disabled={loading} onClick={(event) => { event.stopPropagation(); onTogglePin?.(session.id, !isPinned); }} sx={{ color: isPinned ? colors.buttonBg : colors.textMuted, p: "4px" }}>{isPinned ? <PushPin fontSize="small" /> : <PushPinOutlined fontSize="small" />}</IconButton>
        <button type="button" aria-label={`Delete ${session.title}`} title={session.type === "project" ? "Delete project and its files" : "Delete chat"} onClick={(event) => onDeleteSession(event, session.id)} disabled={loading} style={styles.deleteBtn(loading)}>×</button>
      </div>
      {session.matchedMessages.map((message) => <div key={message.id} onClick={() => onSelectSession(session.id, message.id)} style={{ margin: "4px 8px 0 24px", padding: "6px 8px", color: colors.textMuted, fontSize: 12, borderLeft: `2px solid ${colors.border}`, cursor: "pointer" }}><HighlightText text={message.content.slice(0, 90)} highlight={searchQuery} isDark={isDark} /></div>)}
    </div>;
  };
  const sectionHeading = { color: colors.textMuted, fontSize: 12, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", px: 1, py: 1 };
  const sectionButton = { color: colors.text, borderColor: colors.border, textTransform: "none", justifyContent: "flex-start", mb: 1 };

  return <aside style={styles.aside}><div style={styles.inner}>
    <div style={styles.header}>
      <TextField inputRef={searchInputRef} placeholder="Search chats & messages..." value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} size="small" fullWidth sx={{ ...styles.searchFieldSx, mt: 2 }} slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search /></InputAdornment> } }} />
      <Button onClick={onNewChat} disabled={loading} variant="contained" fullWidth sx={styles.newChatBtnSx(loading)}>+ New Chat</Button>
      <h2 style={{ ...styles.title, marginTop: 16 }}>Local AI Chat</h2>
    </div>
    <div style={styles.list}>
      <Typography sx={sectionHeading}>Projects</Typography>
      <Button variant="outlined" fullWidth onClick={onNewProject} disabled={loading} sx={sectionButton}>+ New Project</Button>
      {filtered.filter((session) => session.type === "project").map(renderSession)}
      <Typography sx={{ ...sectionHeading, mt: 2 }}>Chats</Typography>
      {filtered.filter((session) => session.type !== "project" && !session.projectId).map(renderSession)}
      {!filtered.length && <Box sx={{ p: 2, textAlign: "center", color: "text.secondary" }}><Typography variant="body2">No results found.</Typography></Box>}
    </div>
    <div style={styles.footer}><button type="button" onClick={onClearAllChats} style={{ background: "none", border: "none", color: colors.textMuted, cursor: "pointer", fontSize: 12, textDecoration: "underline", padding: 0 }}>Clear all chats</button></div>
  </div></aside>;
}
