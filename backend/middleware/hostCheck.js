import net from "node:net";

const LOOPBACK_BIND_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1"]);

export const isLoopbackBind = (bindHost) => LOOPBACK_BIND_HOSTS.has(bindHost);

// Split a Host header into hostname and optional port ("[::1]:5000" -> "::1", "5000").
function parseHostHeader(header) {
  const match = /^(?:\[([^\]]+)\]|([^:]+))(?::(\d+))?$/.exec(header);
  if (!match) return null;
  return { hostname: match[1] ?? match[2], port: match[3] };
}

// Guard against DNS rebinding. Loopback names are always allowed. When the server
// is deliberately bound to a non-loopback address (e.g. HOST=0.0.0.0), raw IP
// literals are allowed too, so LAN clients can reach it by IP. Arbitrary domain
// names stay blocked in both modes, because rebinding attacks need a domain name.
// ponytail: LAN access by hostname (e.g. mypc.local) is rejected; add an explicit
// allowlist env var if that is ever needed.
export function createHostCheck({ bindHost, port }) {
  const allowIpLiterals = !isLoopbackBind(bindHost);
  return function hostCheck(req, res, next) {
    const header = typeof req.headers.host === "string" ? req.headers.host.toLowerCase() : "";
    const parsed = parseHostHeader(header);
    const portOk = parsed && (parsed.port === undefined || Number(parsed.port) === port);
    const hostOk =
      parsed &&
      (LOOPBACK_HOSTNAMES.has(parsed.hostname) || (allowIpLiterals && net.isIP(parsed.hostname) !== 0));
    if (portOk && hostOk) return next();
    return res.status(403).json({ error: "Forbidden" });
  };
}
