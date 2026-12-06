// src/components/MessageBubble.jsx
import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { Button, TextField, Tooltip } from "@mui/material";
import { ContentCopy, Edit, Refresh, Check } from "@mui/icons-material";
import { getMessageBubbleStyles, getThemeStyles } from "../theme/theme";
import { stabilizeStreamingMarkdown } from "../utils/streamingMarkdown";
import CodeBlock from "./CodeBlock";

// 格式化相对时间
function formatRelativeTime(dateString) {
  if (!dateString) return "";
  const date = new Date(dateString);
  const now = new Date();
  const diffInSeconds = Math.floor((now - date) / 1000);

  if (diffInSeconds < 60) return "just now";
  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes < 60) return `${diffInMinutes}m ago`;
  const diffInHours = Math.floor(diffInMinutes / 60);
  if (diffInHours < 24) return `${diffInHours}h ago`;
  const diffInDays = Math.floor(diffInHours / 24);
  if (diffInDays < 30) return `${diffInDays}d ago`;
  return date.toLocaleDateString();
}

// 格式化精确时间
function formatFullTime(dateString) {
  if (!dateString) return "";
  return new Date(dateString).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function MessageBubble({
  message,
  theme,
  index,
  isLast,
  isStreaming = false,
  loading,
  onEditMessage,
  onRegenerate,
  onStop,
  onExplainCode,
}) {
  const { isDark, colors } = getThemeStyles(theme);
  const isUser = message.role === "user";
  const styles = getMessageBubbleStyles(theme, isUser);
  const renderedContent = isStreaming ? stabilizeStreamingMarkdown(message.content) : message.content;

  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(message.content);
  const [copied, setCopied] = useState(false);
  const [citationOpen, setCitationOpen] = useState(false);
  const [selectedSource, setSelectedSource] = useState(0);
  const ragSources = Array.isArray(message.ragSources) ? message.ragSources : [];
  useEffect(() => { if (!citationOpen) return undefined; const handleEscape = (event) => { if (event.key === "Escape") setCitationOpen(false); }; window.addEventListener("keydown", handleEscape); return () => window.removeEventListener("keydown", handleEscape); }, [citationOpen]);

  const handleStartEdit = () => {
    if (loading) {
      onStop?.();
    }
    setEditText(message.content);
    setIsEditing(true);
  };

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      console.error("Failed to copy message:", err);
    }
  };

  const handleSaveEdit = () => {
    if (!editText.trim()) return;
    setIsEditing(false);
    if (onEditMessage) {
      onEditMessage(index, editText.trim());
    }
  };

  const handleCancelEdit = () => {
    setEditText(message.content);
    setIsEditing(false);
  };

  return (
    <div
      id={`msg-${message.id}`}
      style={{ ...styles.container, animation: "fadeInUp 0.3s ease-out both" }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: isUser ? "flex-end" : "flex-start",
          maxWidth: isUser ? "85%" : "100%",
          width: isEditing ? "100%" : isUser ? "auto" : "100%",
        }}
      >
        <article
          style={{
            ...styles.bubble,
            maxWidth: "100%",
            width: "100%",
          }}
        >
          {isEditing ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <TextField
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                multiline
                rows={3}
                fullWidth
                size="small"
                sx={{
                  "& .MuiOutlinedInput-root": {
                    color: colors.text,
                    backgroundColor: colors.inputBg,
                    "& fieldset": { borderColor: colors.border },
                  },
                }}
              />
              <div
                style={{
                  display: "flex",
                  gap: 8,
                  justifyContent: "flex-end",
                }}
              >
                <Button
                  size="small"
                  onClick={handleCancelEdit}
                  sx={{ color: colors.textMuted, textTransform: "none" }}
                >
                  Cancel
                </Button>
                <Button
                  size="small"
                  variant="contained"
                  disabled={loading || !editText.trim()}
                  onClick={handleSaveEdit}
                  sx={{
                    backgroundColor: "#4f46e5",
                    color: "#ffffff",
                    textTransform: "none",
                    "&:hover": { backgroundColor: "#3f3bc4" },
                    "&.Mui-disabled": {
                      backgroundColor: isDark ? "#334155" : "#cbd5e1",
                      color: isDark ? "#64748b" : "#94a3b8",
                      opacity: 0.8,
                    },
                  }}
                >
                  {loading ? "Stopping…" : "Save & Resend"}
                </Button>
              </div>
            </div>
          ) : isUser ? (
            <div style={styles.userText}>
              {message.imageBase64 && (
                <div style={{ marginBottom: 8 }}>
                  <img
                    src={`data:${message.mimeType || "image/jpeg"};base64,${message.imageBase64}`}
                    alt={message.file || "Uploaded image"}
                    style={{
                      display: "block",
                      maxWidth: "min(320px, 100%)",
                      maxHeight: 240,
                      borderRadius: 10,
                      objectFit: "contain",
                    }}
                  />
                </div>
              )}
              {message.content}
              {message.file && !message.imageBase64 && (
                <div style={{ marginTop: 8, opacity: 0.8, fontSize: 13 }}>
                  📎 附件: {message.file}
                </div>
              )}
            </div>
          ) : (
            <>
              <ReactMarkdown
                remarkPlugins={[remarkGfm, remarkMath]}
                rehypePlugins={[rehypeKatex]}
                components={{
                  h1: ({ children }) => (
                    <h1 style={styles.markdown.h1}>{children}</h1>
                  ),
                  h2: ({ children }) => (
                    <h2 style={styles.markdown.h2}>{children}</h2>
                  ),
                  h3: ({ children }) => (
                    <h3 style={styles.markdown.h3}>{children}</h3>
                  ),
                  p: ({ children }) => (
                    <div style={styles.markdown.p}>{children}</div>
                  ),
                  pre: ({ children }) => <>{children}</>,
                  code: ({ className, children, ...props }) => {
                    const match = /language-(\w+)/.exec(className || "");
                    const codeText = String(children).replace(/\n$/, "");
                    const isCodeBlock =
                      Boolean(className) || String(children).includes("\n");

                    // 如果是单行代码（比如 `useEffect`），保持原样
                    if (!isCodeBlock) {
                      return (
                        <code {...props} style={styles.markdown.inlineCode}>
                          {children}
                        </code>
                      );
                    }

                    // 如果是代码块，使用 SyntaxHighlighter 渲染
                    return <CodeBlock code={codeText} language={match ? match[1] : "text"} isDark={isDark} isStreaming={isStreaming} loading={loading} onExplain={onExplainCode} />;
                  },
                }}
              >
                {renderedContent}
              </ReactMarkdown>

              {/* AI 流式输出时的闪烁光标 */}
              {isLast && loading && message.content !== "" && (
                <span className="typing-cursor" />
              )}
              {ragSources.length > 0 && (
                <div style={{ marginTop: 10, color: colors.textMuted, overflowWrap: "anywhere" }}>
                  <button type="button" onClick={() => { setSelectedSource(Math.max(0, ragSources.findIndex((source) => Array.isArray(source.chunks) && source.chunks.length > 0))); setCitationOpen((open) => !open); }} aria-expanded={citationOpen} style={{ border: 0, borderRadius: 6, padding: "4px 7px", background: "transparent", color: "inherit", cursor: "pointer", fontSize: 12, textAlign: "left" }}>
                  📎 Referenced {message.ragSources.reduce((total, source) => total + source.chunkCount, 0)} chunks from: {message.ragSources.map((source) => source.displayName || source.source).join(", ")}
                  </button>
                  {citationOpen && ragSources.some((source) => Array.isArray(source.chunks) && source.chunks.length > 0) && (
                    <div style={{ marginTop: 6, padding: 8, borderRadius: 8, background: isDark ? "rgba(30,41,59,.7)" : "rgba(241,245,249,.9)", transition: "opacity 200ms ease" }}>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                        {ragSources.map((source, index) => Array.isArray(source.chunks) && source.chunks.length > 0 && <button key={source.source || index} type="button" onClick={() => setSelectedSource(index)} style={{ border: 0, borderRadius: 999, padding: "3px 8px", background: selectedSource === index ? (isDark ? "#475569" : "#cbd5e1") : "transparent", color: "inherit", cursor: "pointer", fontSize: 11 }}>{source.displayName || source.source}</button>)}
                      </div>
                      {(ragSources[selectedSource]?.chunks || []).map((chunk, index) => <div key={`${ragSources[selectedSource].source}-${index}`} style={{ marginTop: index ? 8 : 0, fontSize: 12 }}><div style={{ fontWeight: 600 }}>Match {Math.round(chunk.score * 100)}%</div><div style={{ marginTop: 3, whiteSpace: "pre-wrap" }}>{chunk.text}</div></div>)}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </article>

        {!isEditing && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              marginTop: 4,
              padding: "0 4px",
              color: colors.textMuted,
              fontSize: 12,
            }}
          >
            {/* 相对时间 */}
            {message.createdAt && (
              <Tooltip
                title={formatFullTime(message.createdAt)}
                placement="top"
                arrow
              >
                <span style={{ cursor: "default", opacity: 0.7 }}>
                  {formatRelativeTime(message.createdAt)}
                </span>
              </Tooltip>
            )}

            {/* 图标组 */}
            <div style={{ display: "flex", gap: 4, marginLeft: 4 }}>
              {/* 👇 新增：用户消息的“重发”按钮 */}
              {isUser && onRegenerate && (
                <Tooltip title="Resend" placement="top" arrow>
                  <button
                    type="button"
                    onClick={() => onRegenerate(index + 1)}
                    // 如果正在生成中，就禁用按钮防止重复点击
                    disabled={loading}
                    style={{
                      background: "none",
                      border: "none",
                      color: "inherit",
                      cursor: loading ? "not-allowed" : "pointer",
                      padding: "4px",
                      display: "flex",
                      alignItems: "center",
                      transition: "color 0.2s",
                      opacity: loading ? 0.5 : 1,
                    }}
                    onMouseEnter={(e) =>
                      !loading && (e.currentTarget.style.color = colors.text)
                    }
                    onMouseLeave={(e) =>
                      !loading &&
                      (e.currentTarget.style.color = colors.textMuted)
                    }
                  >
                    <Refresh fontSize="small" />
                  </button>
                </Tooltip>
              )}

              {/* Regenerate 按钮 (最后一条 AI 消息) */}
              {!isUser && isLast && onRegenerate && (
                <Tooltip title="Regenerate" placement="top" arrow>
                  <button
                    type="button"
                    onClick={() => onRegenerate(index)}
                    style={{
                      background: "none",
                      border: "none",
                      color: "inherit",
                      cursor: "pointer",
                      padding: "4px",
                      display: "flex",
                      alignItems: "center",
                      transition: "color 0.2s",
                    }}
                    onMouseEnter={(e) =>
                      (e.currentTarget.style.color = colors.text)
                    }
                    onMouseLeave={(e) =>
                      (e.currentTarget.style.color = colors.textMuted)
                    }
                  >
                    <Refresh fontSize="small" />
                  </button>
                </Tooltip>
              )}

              {/* Edit 按钮 (仅限用户消息) */}
              {isUser && (
                <Tooltip title="Edit" placement="top" arrow>
                  <button
                    type="button"
                    onClick={handleStartEdit}
                    style={{
                      background: "none",
                      border: "none",
                      color: "inherit",
                      cursor: "pointer",
                      padding: "4px",
                      display: "flex",
                      alignItems: "center",
                      transition: "color 0.2s",
                    }}
                    onMouseEnter={(e) =>
                      (e.currentTarget.style.color = colors.text)
                    }
                    onMouseLeave={(e) =>
                      (e.currentTarget.style.color = colors.textMuted)
                    }
                  >
                    <Edit fontSize="small" />
                  </button>
                </Tooltip>
              )}

              {/* Copy 按钮 (所有消息都有) */}
              <Tooltip
                title={copied ? "Copied!" : "Copy"}
                placement="top"
                arrow
              >
                <button
                  type="button"
                  onClick={handleCopyMessage}
                  style={{
                    background: "none",
                    border: "none",
                    color: copied ? colors.buttonBg : "inherit",
                    cursor: "pointer",
                    padding: "4px",
                    display: "flex",
                    alignItems: "center",
                    transition: "color 0.2s",
                  }}
                  onMouseEnter={(e) =>
                    !copied && (e.currentTarget.style.color = colors.text)
                  }
                  onMouseLeave={(e) =>
                    !copied && (e.currentTarget.style.color = colors.textMuted)
                  }
                >
                  {copied ? (
                    <Check fontSize="small" />
                  ) : (
                    <ContentCopy fontSize="small" />
                  )}
                </button>
              </Tooltip>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default MessageBubble;
