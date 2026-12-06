import test from "node:test";
import assert from "node:assert/strict";
import { stabilizeStreamingMarkdown } from "../src/utils/streamingMarkdown.js";

test("stabilizes fenced Kotlin and JavaScript while streaming", () => {
  assert.ok(stabilizeStreamingMarkdown("```kotlin\nval x = 1").endsWith("\n```"));
  assert.ok(stabilizeStreamingMarkdown("```javascript\nconst x =").endsWith("\n```"));
  assert.ok(stabilizeStreamingMarkdown("~~~txt\npartial").endsWith("\n~~~"));
});

test("closes inline code and bold outside fences", () => {
  assert.equal(stabilizeStreamingMarkdown("`partial"), "`partial`");
  assert.equal(stabilizeStreamingMarkdown("**partial"), "**partial**");
});

test("does not complete bold markers inside a code fence", () => {
  const content = "```js\n**not bold**";
  assert.equal(stabilizeStreamingMarkdown(content), `${content}\n\`\`\``);
});

test("returns empty and already complete content unchanged", () => {
  assert.equal(stabilizeStreamingMarkdown(""), "");
  const complete = "```js\nconst x = 1;\n```\n**done**";
  assert.equal(stabilizeStreamingMarkdown(complete), complete);
});
