import { useState } from "react";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { nightOwl } from "react-syntax-highlighter/dist/esm/styles/prism";
import CopyButton from "./CopyButton";

const COLLAPSE_AT = 20;

export default function CodeBlock({ code, language = "text", isDark, isStreaming, loading, onExplain }) {
  const [expanded, setExpanded] = useState(true);
  const lines = code.split("\n");
  const collapsible = lines.length > COLLAPSE_AT;
  const visibleCode = isStreaming || expanded || !collapsible ? code : lines.slice(0, COLLAPSE_AT).join("\n");

  return <div style={{ position: "relative", margin: "12px 0" }}>
    <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 32, padding: "4px 8px", background: isDark ? "#1e293b" : "#e2e8f0", color: isDark ? "#cbd5e1" : "#334155", fontSize: 11, fontWeight: 700, letterSpacing: ".06em" }}>
      <span>{language.toUpperCase()}</span>
      <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
        <button type="button" onClick={() => onExplain?.(code, language)} disabled={loading} style={{ border: 0, background: "transparent", color: "inherit", cursor: loading ? "not-allowed" : "pointer", fontWeight: 700 }}>Explain</button>
        <CopyButton code={code} isDark={isDark} style={{ position: "static" }} />
      </span>
    </div>
    <SyntaxHighlighter style={nightOwl} language={language || "text"} PreTag="div" showLineNumbers customStyle={{ margin: 0, borderRadius: "0 0 8px 8px", padding: "14px", fontSize: 13, lineHeight: 1.55, backgroundColor: "#0d1117", maxHeight: expanded || !collapsible ? undefined : 390, overflow: "hidden" }}>
      {visibleCode}
    </SyntaxHighlighter>
    {collapsible && !expanded && <div style={{ position: "relative", marginTop: -48, paddingTop: 28, textAlign: "center", background: "linear-gradient(transparent, #0d1117 55%)" }}><button type="button" onClick={() => setExpanded(true)} style={{ position: "relative", border: 0, borderRadius: 6, padding: "6px 12px", background: isDark ? "#475569" : "#334155", color: "#fff", cursor: "pointer" }}>展开全部 ({lines.length} lines)</button></div>}
    {collapsible && expanded && !isStreaming && <button type="button" onClick={() => setExpanded(false)} style={{ marginTop: 6, border: 0, background: "transparent", color: isDark ? "#93c5fd" : "#2563eb", cursor: "pointer", fontSize: 12 }}>折叠代码</button>}
  </div>;
}
