import test from "node:test";
import assert from "node:assert/strict";
import { numberEnv } from "../config/env.js";
import { DEFAULT_CHAT_OPTIONS } from "../routes/chatRoutes.js";
import { NUM_CTX } from "../config/env.js";

test("numberEnv keeps 0 and falls back on empty or invalid values", () => {
  process.env.TEST_NUM = "0";
  assert.equal(numberEnv("TEST_NUM", 0.1), 0);
  process.env.TEST_NUM = "";
  assert.equal(numberEnv("TEST_NUM", 5), 5);
  process.env.TEST_NUM = "abc";
  assert.equal(numberEnv("TEST_NUM", 5), 5);
  delete process.env.TEST_NUM;
  assert.equal(numberEnv("TEST_NUM", 7), 7);
});

test("default num_ctx follows NUM_CTX", () => {
  assert.equal(DEFAULT_CHAT_OPTIONS.num_ctx, NUM_CTX);
});
