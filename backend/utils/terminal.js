const supportsColor = process.stdout.isTTY;

export const c = {
  reset: supportsColor ? "\x1b[0m" : "",
  bold: supportsColor ? "\x1b[1m" : "",
  dim: supportsColor ? "\x1b[90m" : "",
  cyan: supportsColor ? "\x1b[36m" : "",
  green: supportsColor ? "\x1b[32m" : "",
  yellow: supportsColor ? "\x1b[33m" : "",
  red: supportsColor ? "\x1b[31m" : "",
  magenta: supportsColor ? "\x1b[35m" : "",
};

export function timeStamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function clearLine() {
  if (process.stdout.isTTY) {
    process.stdout.write("\r\x1b[2K");
  }
}
