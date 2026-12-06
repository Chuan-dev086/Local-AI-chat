import test from "node:test";
import assert from "node:assert/strict";
import { getDocumentDisplayName, normalizeOriginalName, splitTextIntoChunks } from "../rag-pipeline.js";

test("splits text with overlap and handles empty input", () => {
  assert.deepEqual(splitTextIntoChunks(""), []);
  const chunks = splitTextIntoChunks("0123456789", 6, 2);
  assert.ok(chunks.length > 1);
  assert.ok(chunks[1].length > 0);
});

test("formats current and historical document sources", () => {
  assert.equal(getDocumentDisplayName("report.pdf"), "report.pdf");
  assert.equal(getDocumentDisplayName("uploads/tmp-123"), "tmp-123");
  assert.equal(normalizeOriginalName("notes.md"), "notes.md");
});
