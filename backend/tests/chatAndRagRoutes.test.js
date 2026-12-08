import test, { after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import http from "node:http";
import fs from "node:fs/promises";
import axios from "axios";
import ragRouter, { setRagQdrantClientForTests } from "../routes/ragRoutes.js";
import createChatRouter, { getRagScopeFilter } from "../routes/chatRoutes.js";
import { normalizeRagSources, normalizeSystemInstruction } from "../routes/sessionRoutes.js";
import sessionRouter from "../routes/sessionRoutes.js";
import { Session, normalizeSessionType } from "../models/Session.js";
import { Message } from "../models/Message.js";
import { Document } from "../models/Document.js";
import { COLLECTION_NAME, processDocumentToQdrant, qdrant } from "../rag-pipeline.js";
import { generateTitle } from "../services/ollamaService.js";
import { CORS_ORIGINS } from "../config/env.js";

const app = express();
app.use(express.json());
app.use("/api", ragRouter);
app.use("/api", sessionRouter);
const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());

test("keeps old document vectors when the new batch upsert fails", async () => {
  const originals = {
    readFile: fs.readFile,
    getCollections: qdrant.getCollections,
    upsert: qdrant.upsert,
    delete: qdrant.delete,
    adapter: axios.defaults.adapter,
  };
  const calls = [];
  fs.readFile = async () => "A document body large enough to produce a chunk.";
  qdrant.getCollections = async () => ({ collections: [{ name: COLLECTION_NAME }] });
  qdrant.upsert = async (_collection, { points }) => {
    calls.push({ type: "upsert", points });
    throw new Error("upsert failed");
  };
  qdrant.delete = async (...args) => { calls.push({ type: "delete", args }); };
  axios.defaults.adapter = async (config) => ({ data: { embeddings: JSON.parse(config.data).input.map(() => Array(768).fill(0.1)) }, status: 200, statusText: "OK", headers: {}, config });
  try {
    await assert.rejects(processDocumentToQdrant("document.txt", "document.txt"), /upsert failed/);
    assert.deepEqual(calls.map(({ type }) => type), ["upsert"]);
    assert.ok(calls[0].points.every((point) => point.payload.batchId));
  } finally {
    fs.readFile = originals.readFile;
    qdrant.getCollections = originals.getCollections;
    qdrant.upsert = originals.upsert;
    qdrant.delete = originals.delete;
    axios.defaults.adapter = originals.adapter;
  }
});

test("returns 502 when embedding fails with RAG enabled", async () => {
  const originalAdapter = axios.defaults.adapter;
  axios.defaults.adapter = async () => { throw new Error("ollama unavailable"); };
  const chatApp = express();
  chatApp.use(express.json());
  chatApp.use("/api", createChatRouter({ query: async () => ({ points: [] }) }, { findSession: async () => null }));
  const chatServer = http.createServer(chatApp);
  await new Promise((resolve) => chatServer.listen(0, "127.0.0.1", resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${chatServer.address().port}/api/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId: "s", message: "q", messages: [], useRag: true }) });
    assert.equal(response.status, 502);
  } finally {
    axios.defaults.adapter = originalAdapter;
    await new Promise((resolve) => chatServer.close(resolve));
  }
});

test("lists Qdrant documents grouped by source", async () => {
  setRagQdrantClientForTests({
    getCollections: async () => ({ collections: [{ name: "my_knowledge_base" }] }),
    scroll: async () => ({ points: [{ payload: { source: "a.md", sessionId: "session_test" } }, { payload: { source: "a.md", sessionId: "session_test" } }, { payload: { source: "b.csv", sessionId: "session_test" } }, { payload: { source: "p.md", sessionId: "p1", projectSessionId: "p1" } }] }),
  });
  const response = await fetch(`${base}/api/rag/documents?sessionId=session_test`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { documents: [{ source: "a.md", displayName: "a.md", chunkCount: 2 }, { source: "b.csv", displayName: "b.csv", chunkCount: 1 }] });
  const projectResponse = await fetch(`${base}/api/rag/documents?sessionId=p1`);
  assert.deepEqual(await projectResponse.json(), { documents: [{ source: "p.md", displayName: "p.md", chunkCount: 1 }] });
});

test("session type defaults to chat and normalizes only project as project", async () => {
  const legacy = new Session({ id: "legacy", model: "llama" });
  const project = new Session({ id: "project", model: "llama", type: normalizeSessionType("project") });
  assert.equal(legacy.type, "chat");
  assert.equal(project.type, "project");
  assert.equal(normalizeSessionType("invalid"), "chat");
  await legacy.validate();
  await project.validate();
});

test("creates chat and project sessions and falls back to chat for invalid type", async () => {
  const originalSave = Session.prototype.save;
  const persisted = [];
  Session.prototype.save = async function save() { persisted.push(this); return this; };
  try {
    for (const [id, type] of [["chat-session", "chat"], ["project-session", "project"], ["invalid-session", "bogus"]]) {
      const response = await fetch(`${base}/api/sessions`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, title: id, model: "llama", type }) });
      assert.equal(response.status, 201);
    }
    assert.deepEqual(persisted.map((session) => session.type), ["chat", "project", "chat"]);
  } finally {
    Session.prototype.save = originalSave;
  }
});

test("does not write messages for a missing session", async () => {
  const originalFindOne = Session.findOne;
  const originalBulkWrite = Message.bulkWrite;
  const writes = [];
  Session.findOne = async () => null;
  Message.bulkWrite = async (...args) => { writes.push(args); };
  try {
    const response = await fetch(`${base}/api/sessions/missing-session/messages`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "hello" }] }),
    });
    assert.equal(response.status, 404);
    assert.deepEqual(writes, []);
  } finally {
    Session.findOne = originalFindOne;
    Message.bulkWrite = originalBulkWrite;
  }
});

test("RAG filters isolate project chunks from global chat documents", () => {
  assert.deepEqual(getRagScopeFilter({ type: "project" }, "p1"), { must: [{ key: "projectSessionId", match: { value: "p1" } }] });
  assert.deepEqual(getRagScopeFilter({ type: "chat" }, "c1"), { must: [{ is_empty: { key: "projectSessionId" } }] });
  assert.deepEqual(getRagScopeFilter(null, "legacy"), { must: [{ is_empty: { key: "projectSessionId" } }] });
});

test("rejects document deletion without source", async () => {
  const response = await fetch(`${base}/api/rag/documents`, { method: "DELETE", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(response.status, 400);
});

test("returns 502 when the knowledge base is unavailable", async () => {
  setRagQdrantClientForTests({ getCollections: async () => { throw new Error("qdrant down"); } });
  const response = await fetch(`${base}/api/rag/documents?sessionId=session_test`);
  assert.equal(response.status, 502);
});

test("validates persisted RAG source metadata boundaries", () => {
  assert.equal(normalizeRagSources([{ source: "a", displayName: "A", chunkCount: 1, maxScore: 0.5 }]).length, 1);
  assert.equal(normalizeRagSources([{ source: "a", displayName: "A", chunkCount: 0, maxScore: 0.5 }]), undefined);
  assert.equal(normalizeRagSources([{ source: "a", displayName: "A", chunkCount: 1, maxScore: 2 }]), undefined);
  assert.equal(normalizeRagSources([{ source: "a".repeat(257), displayName: "A", chunkCount: 1, maxScore: 0.5 }]), undefined);
});

test("normalizes project instructions at the trusted boundary", () => {
  assert.equal(normalizeSystemInstruction(`  ${"x".repeat(5000)}  `).length, 4000);
  assert.equal(normalizeSystemInstruction({ role: "system" }), "");
});

test("keeps bounded RAG chunk previews and filters invalid chunks", () => {
  const result = normalizeRagSources([{ source: "a", displayName: "A", chunkCount: 2, maxScore: 0.9, chunks: [
    { score: 0.9, text: "x".repeat(700) },
    { score: "bad", text: "ignored" },
    { score: 0.4, text: "kept" },
    { score: 0.3, text: "extra" },
    { score: 0.2, text: "trimmed" },
  ] }]);
  assert.equal(result[0].chunks.length, 2);
  assert.equal(result[0].chunks[0].text.length, 600);
  assert.deepEqual(result[0].chunks[1], { score: 0.4, text: "kept" });
});

test("deletes a project session and cleans Session, Message, Document and project vectors", async () => {
  const originals = {
    findOne: Session.findOne,
    find: Session.find,
    findOneAndDelete: Session.findOneAndDelete,
    messageDeleteMany: Message.deleteMany,
    documentDeleteMany: Document.deleteMany,
    getCollections: qdrant.getCollections,
    delete: qdrant.delete,
  };
  const deleted = { messages: [], documents: [], vectors: [] };
  const session = { id: "project-del", type: "project" };
  Session.findOne = async () => session;
  Session.find = () => ({ select: () => ({ lean: async () => [] }) });
  Session.findOneAndDelete = async () => session;
  Message.deleteMany = async (filter) => { deleted.messages.push(filter); return { deletedCount: 1 }; };
  Document.deleteMany = async (filter) => { deleted.documents.push(filter); return { deletedCount: 1 }; };
  qdrant.getCollections = async () => ({ collections: [{ name: COLLECTION_NAME }] });
  qdrant.delete = async (collection, params) => { deleted.vectors.push({ collection, ...params }); return {}; };
  try {
    const response = await fetch(`${base}/api/sessions/${session.id}`, { method: "DELETE" });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { success: true, sessionId: session.id });
    assert.deepEqual(deleted.messages, [{ sessionId: session.id }]);
    assert.deepEqual(deleted.documents, [{ sessionId: session.id }]);
    assert.deepEqual(deleted.vectors.map((call) => call.filter), [
      { must: [{ key: "projectSessionId", match: { value: session.id } }] },
      { must: [{ key: "sessionId", match: { value: session.id } }] },
    ]);
    assert.ok(deleted.vectors.every((call) => call.collection === COLLECTION_NAME));
  } finally {
    Session.findOne = originals.findOne;
    Session.find = originals.find;
    Session.findOneAndDelete = originals.findOneAndDelete;
    Message.deleteMany = originals.messageDeleteMany;
    Document.deleteMany = originals.documentDeleteMany;
    qdrant.getCollections = originals.getCollections;
    qdrant.delete = originals.delete;
  }
});

test("getRagScopeFilter uses projectId for project subsessions", () => {
  assert.deepEqual(
    getRagScopeFilter({ type: "chat", projectId: "proj-1" }, "chat-1"),
    { must: [{ key: "projectSessionId", match: { value: "proj-1" } }] },
  );
  assert.deepEqual(
    getRagScopeFilter({ type: "chat", projectId: null }, "chat-2"),
    { must: [{ is_empty: { key: "projectSessionId" } }] },
  );
});

test("GET /sessions filters by projectId and DELETE /sessions/:id cascades project subsessions", async () => {
  const originals = {
    aggregate: Session.aggregate,
    findOne: Session.findOne,
    find: Session.find,
    findOneAndDelete: Session.findOneAndDelete,
    sessionDeleteMany: Session.deleteMany,
    messageDeleteMany: Message.deleteMany,
    documentDeleteMany: Document.deleteMany,
    getCollections: qdrant.getCollections,
    qdrantDelete: qdrant.delete,
  };
  let lastPipeline = null;
  const deleted = { sessions: [], messages: [] };
  Session.aggregate = async (pipeline) => {
    lastPipeline = pipeline;
    return [{ id: "child-1", type: "chat", projectId: "proj-1", messages: [] }];
  };
  Session.findOne = async () => ({ id: "proj-1", type: "project" });
  Session.find = () => ({ select: () => ({ lean: async () => [{ id: "child-1" }, { id: "child-2" }] }) });
  Session.findOneAndDelete = async () => ({ id: "proj-1", type: "project" });
  Session.deleteMany = async (filter) => { deleted.sessions.push(filter); };
  Message.deleteMany = async (filter) => { deleted.messages.push(filter); };
  Document.deleteMany = async () => {};
  qdrant.getCollections = async () => ({ collections: [] });
  qdrant.delete = async () => {};
  try {
    const listRes = await fetch(`${base}/api/sessions?projectId=proj-1`);
    assert.equal(listRes.status, 200);
    assert.deepEqual(lastPipeline[0], { $match: { projectId: "proj-1" } });

    const delRes = await fetch(`${base}/api/sessions/proj-1`, { method: "DELETE" });
    assert.equal(delRes.status, 200);
    assert.deepEqual(deleted.sessions, [{ projectId: "proj-1" }]);
    assert.deepEqual(deleted.messages, [
      { sessionId: { $in: ["child-1", "child-2"] } },
      { sessionId: "proj-1" },
    ]);
  } finally {
    Session.aggregate = originals.aggregate;
    Session.findOne = originals.findOne;
    Session.find = originals.find;
    Session.findOneAndDelete = originals.findOneAndDelete;
    Session.deleteMany = originals.sessionDeleteMany;
    Message.deleteMany = originals.messageDeleteMany;
    Document.deleteMany = originals.documentDeleteMany;
    qdrant.getCollections = originals.getCollections;
    qdrant.delete = originals.qdrantDelete;
  }
});

test("rejects /rag/upload without an allowlisted Origin", async () => {
  const form = () => { const body = new FormData(); body.append("file", new Blob(["hello"], { type: "text/plain" }), "a.txt"); return body; };
  const missing = await fetch(`${base}/api/rag/upload`, { method: "POST", body: form() });
  assert.equal(missing.status, 403);
  const foreign = await fetch(`${base}/api/rag/upload`, { method: "POST", headers: { origin: "https://evil.example" }, body: form() });
  assert.equal(foreign.status, 403);
  // An allowlisted origin passes the guard and reaches validation (bad sessionId -> 400).
  const allowed = form();
  allowed.append("sessionId", "bad id!");
  const ok = await fetch(`${base}/api/rag/upload`, { method: "POST", headers: { origin: CORS_ORIGINS[0] }, body: allowed });
  assert.equal(ok.status, 400);
});

test("generateTitle aborts when Ollama hangs past the timeout", async () => {
  const originalAdapter = axios.defaults.adapter;
  // Simulate a hanging request that only settles when aborted.
  axios.defaults.adapter = (config) => new Promise((_, reject) => {
    config.signal.addEventListener("abort", () => reject(new axios.CanceledError("aborted")));
  });
  try {
    const started = Date.now();
    await assert.rejects(generateTitle("prompt", 50), (error) => axios.isCancel(error));
    assert.ok(Date.now() - started < 2000);
  } finally {
    axios.defaults.adapter = originalAdapter;
  }
});

test("message ids are unique per session, not globally", () => {
  assert.notEqual(Message.schema.path("id").options.unique, true);
  const compound = Message.schema.indexes().find(([fields]) => fields.sessionId === 1 && fields.id === 1);
  assert.ok(compound, "expected a { sessionId, id } index");
  assert.equal(compound[1].unique, true);
});

test("Qdrant URL and embedding model are configurable via env", async () => {
  process.env.QDRANT_URL = "http://qdrant.test:7333";
  process.env.EMBEDDING_MODEL = "mxbai-embed-large";
  const env = await import(`../config/env.js?reload=${Date.now()}`);
  assert.equal(env.QDRANT_URL, "http://qdrant.test:7333");
  assert.equal(env.EMBEDDING_MODEL, "mxbai-embed-large");
  delete process.env.QDRANT_URL;
  delete process.env.EMBEDDING_MODEL;
});

test("GET /sessions returns metadata only", async () => {
  const originalAggregate = Session.aggregate;
  let pipeline = null;
  Session.aggregate = async (stages) => { pipeline = stages; return [{ id: "s1", type: "chat" }]; };
  try {
    const response = await fetch(`${base}/api/sessions?includeMessages=true`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { sessions: [{ id: "s1", type: "chat" }] });
    assert.ok(!pipeline.some((stage) => stage.$lookup), "session list must never join messages");
  } finally {
    Session.aggregate = originalAggregate;
  }
});

test("GET /sessions/:id/messages returns one session's messages sorted, 404 when missing", async () => {
  const originals = { findOne: Session.findOne, find: Message.find };
  let query = null;
  let sort = null;
  Message.find = (filter) => { query = filter; return { sort: (s) => { sort = s; return { lean: async () => [{ id: "m1", role: "user", content: "hi" }] }; } }; };
  try {
    Session.findOne = async () => ({ id: "s1" });
    const ok = await fetch(`${base}/api/sessions/s1/messages`);
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { messages: [{ id: "m1", role: "user", content: "hi" }] });
    assert.deepEqual(query, { sessionId: "s1" });
    assert.deepEqual(sort, { createdAt: 1 });
    Session.findOne = async () => null;
    assert.equal((await fetch(`${base}/api/sessions/nope/messages`)).status, 404);
  } finally {
    Session.findOne = originals.findOne;
    Message.find = originals.find;
  }
});

test("POST /sessions/:id/messages upserts only the sent messages and never deletes", async () => {
  const originals = { findOne: Session.findOne, updateOne: Session.updateOne, bulkWrite: Message.bulkWrite, deleteMany: Message.deleteMany };
  const writes = [];
  let deleted = false;
  Session.findOne = async () => ({ id: "s1" });
  Session.updateOne = async () => {};
  Message.bulkWrite = async (ops) => { writes.push(ops); };
  Message.deleteMany = async () => { deleted = true; };
  const post = (messages) => fetch(`${base}/api/sessions/s1/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages }) });
  try {
    const ok = await post([{ id: "m2", role: "assistant", content: "answer" }]);
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { success: true, count: 1 });
    assert.equal(writes[0].length, 1);
    assert.deepEqual(writes[0][0].updateOne.filter, { sessionId: "s1", id: "m2" });
    assert.equal(writes[0][0].updateOne.upsert, true);
    assert.equal(deleted, false);
    assert.equal((await post([{ role: "user", content: "no id" }])).status, 400);
    assert.equal((await post("not-an-array")).status, 400);
    assert.equal(writes.length, 1);
  } finally {
    Object.assign(Session, { findOne: originals.findOne, updateOne: originals.updateOne });
    Object.assign(Message, { bulkWrite: originals.bulkWrite, deleteMany: originals.deleteMany });
  }
});

test("chat request looks up the session exactly once", async () => {
  const originalAdapter = axios.defaults.adapter;
  axios.defaults.adapter = async () => { throw new Error("ollama unavailable"); };
  let lookups = 0;
  const chatApp = express();
  chatApp.use(express.json());
  chatApp.use("/api", createChatRouter({ query: async () => ({ points: [] }) }, { findSession: async () => { lookups += 1; return { id: "s1", type: "chat" }; } }));
  const chatServer = http.createServer(chatApp);
  await new Promise((resolve) => chatServer.listen(0, "127.0.0.1", resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${chatServer.address().port}/api/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId: "s1", message: "hi", useRag: true }) });
    assert.equal(response.status, 502);
    assert.equal(lookups, 1);
  } finally {
    axios.defaults.adapter = originalAdapter;
    await new Promise((resolve) => chatServer.close(resolve));
  }
});

// Chainable stand-in for a Mongoose query that resolves to `data`.
const query = (data, onFilter) => ({ sort() { return this; }, select() { return this; }, limit() { return this; }, lean: async () => data, onFilter });

test("GET /sessions/search matches titles and message content with snippets", async () => {
  const originals = { sessionFind: Session.find, messageFind: Message.find };
  const filters = { sessions: [], messages: [] };
  Session.find = (filter) => {
    filters.sessions.push(filter);
    if (filter.title) return query([{ id: "s-title" }]);
    if (filter.id) return query([{ id: "s-title", title: "Python tips" }, { id: "s-msg", title: "Other" }]);
    return query([]);
  };
  Message.find = (filter) => {
    filters.messages.push(filter);
    return query([{ id: "m1", sessionId: "s-msg", content: "I love python" }, { id: "m2", sessionId: "s-msg", content: "python again" }]);
  };
  try {
    const response = await fetch(`${base}/api/sessions/search?q=${encodeURIComponent("python")}`);
    assert.equal(response.status, 200);
    const { sessions } = await response.json();
    assert.deepEqual(sessions.map((s) => s.id), ["s-title", "s-msg"]);
    assert.deepEqual(sessions[0].matchedMessages, []);
    assert.deepEqual(sessions[1].matchedMessages.map((m) => m.id), ["m1", "m2"]);
    assert.ok(filters.sessions[0].title.test("PYTHON"), "title search is case-insensitive");
    assert.ok(filters.messages[0].content instanceof RegExp);
  } finally {
    Session.find = originals.sessionFind;
    Message.find = originals.messageFind;
  }
});

test("GET /sessions/search escapes regex input, scopes to projectId and validates q", async () => {
  const originals = { sessionFind: Session.find, messageFind: Message.find };
  const filters = { sessions: [], messages: [] };
  Session.find = (filter) => { filters.sessions.push(filter); return query(filter.projectId && !filter.title ? [{ id: "child-1" }] : []); };
  Message.find = (filter) => { filters.messages.push(filter); return query([]); };
  try {
    const response = await fetch(`${base}/api/sessions/search?q=${encodeURIComponent("a.*(")}&projectId=proj-1`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { sessions: [] });
    const titleFilter = filters.sessions.find((f) => f.title);
    assert.equal(titleFilter.projectId, "proj-1");
    assert.ok(titleFilter.title.test("xa.*(y") && !titleFilter.title.test("abc"), "special characters are literal");
    assert.deepEqual(filters.messages[0].sessionId, { $in: ["child-1"] });
    assert.equal((await fetch(`${base}/api/sessions/search?q=`)).status, 400);
    assert.equal((await fetch(`${base}/api/sessions/search?q=${"x".repeat(201)}`)).status, 400);
  } finally {
    Session.find = originals.sessionFind;
    Message.find = originals.messageFind;
  }
});

test("PUT /sessions/:id/messages rejects messages without an id", async () => {
  const originals = { findOne: Session.findOne, bulkWrite: Message.bulkWrite, deleteMany: Message.deleteMany };
  const calls = [];
  Session.findOne = async () => ({ id: "s1" });
  Message.bulkWrite = async () => { calls.push("bulkWrite"); };
  Message.deleteMany = async () => { calls.push("deleteMany"); };
  try {
    const response = await fetch(`${base}/api/sessions/s1/messages`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: [{ id: "m1", role: "user", content: "ok" }, { role: "user", content: "no id" }] }) });
    assert.equal(response.status, 400);
    assert.deepEqual(calls, [], "nothing is written or deleted");
  } finally {
    Object.assign(Session, { findOne: originals.findOne });
    Object.assign(Message, { bulkWrite: originals.bulkWrite, deleteMany: originals.deleteMany });
  }
});

test("createEmbeddings sends one batch request and validates the response", async () => {
  const { createEmbeddings } = await import("../services/ollamaService.js");
  const { EMBEDDING_MODEL } = await import("../config/env.js");
  const originalAdapter = axios.defaults.adapter;
  const requests = [];
  try {
    axios.defaults.adapter = async (config) => {
      requests.push({ url: config.url, body: JSON.parse(config.data) });
      return { data: { embeddings: [[0.1, 0.2], [0.3, 0.4]] }, status: 200, statusText: "OK", headers: {}, config };
    };
    assert.deepEqual(await createEmbeddings(["a", "b"]), [[0.1, 0.2], [0.3, 0.4]]);
    assert.equal(requests.length, 1);
    assert.match(requests[0].url, /\/api\/embed$/);
    assert.deepEqual(requests[0].body, { model: EMBEDDING_MODEL, input: ["a", "b"] });

    // Count mismatch or malformed vectors must fail loudly, never store misaligned chunks.
    axios.defaults.adapter = async (config) => ({ data: { embeddings: [[0.1]] }, status: 200, statusText: "OK", headers: {}, config });
    await assert.rejects(createEmbeddings(["a", "b"]), /1 embeddings for 2 inputs/);
    axios.defaults.adapter = async (config) => ({ data: { embedding: [0.1] }, status: 200, statusText: "OK", headers: {}, config });
    await assert.rejects(createEmbeddings(["a"]), /no embeddings/);
  } finally {
    axios.defaults.adapter = originalAdapter;
  }
});

test("processDocumentToQdrant embeds chunks in batches and keeps chunk order", async () => {
  const { EMBED_BATCH_SIZE } = await import("../rag-pipeline.js");
  const originals = { readFile: fs.readFile, getCollections: qdrant.getCollections, upsert: qdrant.upsert, delete: qdrant.delete, adapter: axios.defaults.adapter };
  const batchSizes = [];
  let upserted = null;
  // ~110KB of text -> ~80 chunks of 1500 chars, i.e. several embed batches.
  fs.readFile = async () => Array.from({ length: 2000 }, (_, i) => `Sentence number ${i} talks about something useful here.`).join(" ");
  qdrant.getCollections = async () => ({ collections: [{ name: COLLECTION_NAME }] });
  qdrant.upsert = async (_collection, { points }) => { upserted = points; };
  qdrant.delete = async () => {};
  axios.defaults.adapter = async (config) => {
    const { input } = JSON.parse(config.data);
    batchSizes.push(input.length);
    // Encode each chunk's length in its vector so alignment can be verified.
    return { data: { embeddings: input.map((text) => [text.length]) }, status: 200, statusText: "OK", headers: {}, config };
  };
  try {
    const { chunkCount } = await processDocumentToQdrant("doc.txt", "doc.txt");
    assert.ok(batchSizes.length > 1, "expected more than one batch");
    assert.ok(batchSizes.every((size) => size <= EMBED_BATCH_SIZE));
    assert.equal(batchSizes.reduce((a, b) => a + b, 0), chunkCount);
    assert.ok(upserted.every((point) => point.vector[0] === point.payload.text.length), "vectors stay aligned with chunks");
  } finally {
    Object.assign(fs, { readFile: originals.readFile });
    Object.assign(qdrant, { getCollections: originals.getCollections, upsert: originals.upsert, delete: originals.delete });
    axios.defaults.adapter = originals.adapter;
  }
});

test("host check blocks rebinding on loopback and allows LAN IPs only when bound to 0.0.0.0", async () => {
  const { createHostCheck } = await import("../middleware/hostCheck.js");
  const run = (check, host) => {
    let status = 200;
    const res = { status(code) { status = code; return this; }, json() { return this; } };
    check({ headers: { host } }, res, () => {});
    return status;
  };
  const loopback = createHostCheck({ bindHost: "127.0.0.1", port: 5000 });
  for (const host of ["localhost:5000", "127.0.0.1:5000", "[::1]:5000", "localhost"]) assert.equal(run(loopback, host), 200, host);
  for (const host of ["192.168.1.20:5000", "evil.example:5000", "localhost:6000", "", undefined]) assert.equal(run(loopback, host), 403, String(host));

  const lan = createHostCheck({ bindHost: "0.0.0.0", port: 5000 });
  for (const host of ["192.168.1.20:5000", "10.0.0.5", "[fe80::1]:5000", "localhost:5000"]) assert.equal(run(lan, host), 200, host);
  for (const host of ["evil.example:5000", "attacker.com", "192.168.1.20:6000"]) assert.equal(run(lan, host), 403, host);
});
