import express from "express";
import { QdrantClient } from "@qdrant/js-client-rest";
import { QDRANT_URL } from "./config/env.js";
import { corsMiddleware } from "./middleware/cors.js";
import { errorHandler } from "./middleware/errorHandler.js";
import modelRoutes from "./routes/modelRoutes.js";
import sessionRoutes from "./routes/sessionRoutes.js";
import ragRoutes from "./routes/ragRoutes.js";
import createChatRouter from "./routes/chatRoutes.js";

const app = express();
const qdrant = new QdrantClient({ url: QDRANT_URL });

app.use(corsMiddleware);
app.use(express.json({ limit: "20mb" }));
app.use("/api", modelRoutes);
app.use("/api", sessionRoutes);
app.use("/api", ragRoutes);
app.use("/api", createChatRouter(qdrant));
app.use(errorHandler);

export default app;
