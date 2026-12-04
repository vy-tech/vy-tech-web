import "../firebase-shim.js";

import express from "express";
import { onRequest } from "firebase-functions/v2/https";

import { keyHashHmacSecret, seaweedAccessKey, seaweedSecretKey } from "./helpers.js";
import { requireApiKey } from "./middleware.js";
import videoRoutes from "./routes/video.js";
import fetchRoutes from "./routes/fetch.js";
import locationsRoutes from "./routes/locations.js";
import eventsRoutes from "./routes/events.js";

// ── Express app ─────────────────────────────────────────────────────────────

const v1App = express();

// Annotation POSTs can carry thousands of items, so that route alone gets a
// larger body limit; everything else keeps express's 100kb default.
const annotationsPostPath = /^\/videos?\/[^/]+\/annotations\/?$/;
const largeJson = express.json({ limit: "8mb" });
const defaultJson = express.json();
v1App.use((req, res, next) =>
    req.method === "POST" && annotationsPostPath.test(req.path)
        ? largeJson(req, res, next)
        : defaultJson(req, res, next)
);
v1App.use(requireApiKey);

const functionApp = express();
functionApp.use("/api/v1", v1App);

// Export for development server
export { v1App };

// ── Routes ─────────────────────────────────────────────────────────────────

v1App.get("/health", (req, res) => {
    res.json({ status: "ok" });
});

v1App.use("/video", videoRoutes);
v1App.use("/videos", videoRoutes);
v1App.use("/fetch", fetchRoutes);
v1App.use("/locations", locationsRoutes);
v1App.use("/event", eventsRoutes);
v1App.use("/events", eventsRoutes);

// Body parser errors (oversized or malformed JSON) as JSON, not HTML.
v1App.use((err, req, res, next) => {
    if (err?.type === "entity.too.large") {
        return res.status(413).json({
            error: "Payload Too Large",
            message: "Request body exceeds the size limit",
        });
    }
    if (err?.type === "entity.parse.failed") {
        return res
            .status(400)
            .json({ error: "Bad Request", message: "Malformed JSON body" });
    }
    return next(err);
});

// ── Cloud Function export ───────────────────────────────────────────────────

console.log("Setting up Cloud Function export...");
export const v1 = onRequest(
    {
        region: "us-central1",
        memory: "512MiB",
        timeoutSeconds: 60,
        invoker: "public",
        secrets: [keyHashHmacSecret, seaweedAccessKey, seaweedSecretKey],
    },
    functionApp
);
