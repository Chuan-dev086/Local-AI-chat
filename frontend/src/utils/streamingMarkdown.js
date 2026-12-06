const FENCE_PATTERN = /^(\s*)(`{3,}|~{3,})/;

export function stabilizeStreamingMarkdown(content) {
  if (typeof content !== "string" || content.length === 0) return content || "";
  const lines = content.split("\n");
  let fence = null;
  let outsideText = "";
  for (const line of lines) {
    const match = line.match(FENCE_PATTERN);
    if (match) {
      const marker = match[2];
      if (!fence) fence = { char: marker[0], length: marker.length };
      else if (fence.char === marker[0]) fence = null;
    }
    if (!match && !fence) outsideText += `${line}\n`;
  }
  let result = content;
  if ((outsideText.match(/`/g) || []).length % 2 === 1) result += "`";
  if ((outsideText.match(/\*\*/g) || []).length % 2 === 1) result += "**";
  if (fence) result += `${result.endsWith("\n") ? "" : "\n"}${fence.char.repeat(fence.length)}`;
  return result;
}
