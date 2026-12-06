export function getImageByteLength(base64OrDataUrl) {
  if (typeof base64OrDataUrl !== "string") return 0;
  const commaIdx = base64OrDataUrl.indexOf(",");
  const rawBase64 =
    commaIdx !== -1 ? base64OrDataUrl.slice(commaIdx + 1) : base64OrDataUrl;
  return Buffer.byteLength(rawBase64, "base64");
}
