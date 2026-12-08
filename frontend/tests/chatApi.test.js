import test from "node:test";
import assert from "node:assert/strict";
import { streamChat, truncateMessagesByCharLimit } from "../src/api/chatApi.js";

test("truncates context and keeps a user message at the start", () => {
  const messages = [
    { role: "user", content: "old" },
    { role: "assistant", content: "answer" },
    { role: "user", content: "new" },
    { role: "assistant", content: "latest" },
  ];
  const result = truncateMessagesByCharLimit(messages, 10);
  assert.equal(result[0].role, "user");
  assert.ok(result.every((message, index) => index === 0 || message.role !== result[index - 1].role));
});

test("parses split NDJSON, multibyte text and RAG metadata", async () => {
  const encoder = new TextEncoder();
  const payload = [
    JSON.stringify({ ragSources: [{ source: "notes.md", displayName: "notes.md", chunkCount: 1, maxScore: 0.9 }], done: false }),
    JSON.stringify({ content: "你" , done: false }),
    JSON.stringify({ content: "好", done: false }),
    JSON.stringify({ content: "", done: true }),
  ].join("\n") + "\n";
  const bytes = encoder.encode(payload);
  const split = payload.indexOf("你");
  const splitByte = encoder.encode(payload.slice(0, split + 1)).byteLength - 1;
  const stream = new ReadableStream({ start(controller) { controller.enqueue(bytes.slice(0, splitByte)); controller.enqueue(bytes.slice(splitByte, splitByte + 1)); controller.enqueue(bytes.slice(splitByte + 1)); controller.close(); } });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(stream, { status: 200, headers: { "content-type": "application/x-ndjson" } });
  try {
    let content = "";
    let sources = null;
    await streamChat({ sessionId: "s", message: "q", messages: [], onChunk: (chunk) => { content += chunk; }, onRagSources: (value) => { sources = value; } });
    assert.equal(content, "你好");
    assert.equal(sources[0].source, "notes.md");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("planMessageSync appends with POST and truncates with PUT", async () => {
  const { planMessageSync } = await import("../src/api/chatApi.js");
  const history = [{ id: "u1" }, { id: "a1" }];
  const turn = [{ id: "u2" }, { id: "a2" }];
  assert.deepEqual(planMessageSync(2, history, [...history, ...turn]), { method: "POST", messages: turn });
  const edited = [{ id: "u1b" }, { id: "a1b" }];
  assert.deepEqual(planMessageSync(4, [], edited), { method: "PUT", messages: edited });
});

test("searchSessions encodes the query and project scope", async () => {
  const { searchSessions } = await import("../src/api/chatApi.js");
  const originalFetch = globalThis.fetch;
  let url = null;
  globalThis.fetch = async (requestUrl) => { url = requestUrl; return new Response(JSON.stringify({ sessions: [{ id: "s1", matchedMessages: [] }] }), { status: 200 }); };
  try {
    const sessions = await searchSessions("a&b c", { projectId: "p1" });
    assert.deepEqual(sessions, [{ id: "s1", matchedMessages: [] }]);
    assert.match(url, /\/sessions\/search\?q=a%26b\+c&projectId=p1$/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
