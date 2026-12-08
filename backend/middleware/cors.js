import cors from "cors";
import { CORS_ORIGINS } from "../config/env.js";

export const corsMiddleware = cors({
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    return callback(null, CORS_ORIGINS.includes(origin));
  },
});

// Reject requests whose Origin header is missing or not allowlisted.
// Used on routes that accept "simple" requests (e.g. multipart uploads),
// which browsers send cross-site without a CORS preflight.
export function requireAllowedOrigin(req, res, next) {
  const origin = req.headers.origin;
  if (typeof origin === "string" && CORS_ORIGINS.includes(origin)) return next();
  return res.status(403).json({ error: "Forbidden origin." });
}
