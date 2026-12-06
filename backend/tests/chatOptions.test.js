import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CHAT_OPTIONS, normalizeChatOptions } from "../routes/chatRoutes.js";

test("normalizes valid model options and strips unknown fields", () => {
  assert.deepEqual(normalizeChatOptions({ temperature: 1.2, top_p: 0.5, num_ctx: 8192, extra: "ignored" }), { temperature: 1.2, top_p: 0.5, num_ctx: 8192 });
});

test("falls back for invalid, injected, and out-of-range model options", () => {
  assert.deepEqual(normalizeChatOptions({ temperature: "2", top_p: NaN, num_ctx: 1, __proto__: { polluted: true } }), DEFAULT_CHAT_OPTIONS);
  assert.deepEqual(normalizeChatOptions({ temperature: 3, top_p: 0, num_ctx: 32769 }), DEFAULT_CHAT_OPTIONS);
  assert.deepEqual(normalizeChatOptions([]), DEFAULT_CHAT_OPTIONS);
});

test("accepts the documented numeric boundaries", () => {
  assert.deepEqual(normalizeChatOptions({ temperature: 0, top_p: 1, num_ctx: 32768 }), { temperature: 0, top_p: 1, num_ctx: 32768 });
  assert.equal(normalizeChatOptions({ num_ctx: 512 }).num_ctx, 512);
});
