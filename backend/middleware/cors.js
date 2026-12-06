import cors from "cors";
import { CORS_ORIGINS } from "../config/env.js";

export const corsMiddleware = cors({
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    return callback(null, CORS_ORIGINS.includes(origin));
  },
});
