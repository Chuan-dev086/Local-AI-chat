import express from "express";
import { connectDB } from "./db.js";
import app from "./app.js";
import {
  CORS_ORIGINS,
  HOST,
  MAX_CONTEXT_MESSAGES,
  MAX_OUTPUT_TOKENS,
  NUM_CTX,
  OLLAMA_URL,
  PORT,
} from "./config/env.js";

process.on("unhandledRejection", (reason) => {
  console.error("[Process] unhandled rejection:", reason);
});

process.on("uncaughtException", (error) => {
  console.error("[Process] uncaught exception:", error);
  process.exit(1);
});

// DNS rebinding defense: only accept requests whose Host header targets loopback on our port.
const ALLOWED_HOSTS = new Set([
  `localhost:${PORT}`,
  `127.0.0.1:${PORT}`,
  `[::1]:${PORT}`,
  "localhost",
  "127.0.0.1",
]);

function hostCheck(req, res, next) {
  const host = typeof req.headers.host === "string" ? req.headers.host.toLowerCase() : "";
  if (ALLOWED_HOSTS.has(host)) return next();
  return res.status(403).json({ error: "Forbidden" });
}

const guardedApp = express();
guardedApp.use(hostCheck);
guardedApp.use(app);

connectDB().then(() => {
  const isLoopback = ["127.0.0.1", "localhost", "::1"].includes(HOST);
  if (!isLoopback) {
    console.warn("\n" + "=".repeat(70));
    console.warn(`[SECURITY WARNING] Server is bound to a non-loopback host: ${HOST}`);
    console.warn("There is currently NO authentication or access control enabled.");
    console.warn("Exposing this server to LAN or public network carries serious security risks!");
    console.warn("=".repeat(70) + "\n");
  }

  const server = guardedApp.listen(PORT, HOST, () => {
    const addr = server.address();
    const actualHost = typeof addr === "object" && addr ? addr.address : HOST;
    const actualPort = typeof addr === "object" && addr ? addr.port : PORT;
    console.log(`Server running at http://${actualHost}:${actualPort}`);
    console.log(`Ollama URL: ${OLLAMA_URL}`);
    console.log(`CORS origins: ${CORS_ORIGINS.join(", ")}`);
    console.log(`Max context messages: ${MAX_CONTEXT_MESSAGES}`);
    console.log(`Max output tokens: ${MAX_OUTPUT_TOKENS}`);
    console.log(`Context window (num_ctx): ${NUM_CTX}`);
  });

  server.on("error", (error) => {
    if (error.code === "EADDRINUSE") {
      console.error(`Port ${PORT} on ${HOST} is already in use. Stop the other process or change PORT/HOST in .env.`);
    } else {
      console.error("Server error:", error);
    }
    process.exit(1);
  });
});
