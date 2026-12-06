export function errorHandler(err, req, res, next) {
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "请求体不是有效的 JSON。" });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ error: "请求体超出大小限制（最大 20MB）。" });
  }
  console.error("[Server] Unhandled middleware error:", err.message);
  res.status(500).json({ error: "服务器内部错误。" });
}
