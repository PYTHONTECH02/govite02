import dotenv from "dotenv";
import express, { type NextFunction, type Request, type Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AUDIO_BITRATES, FORMATS, FORMAT_IDS, type AudioBitrate } from "./src/lib/formats.ts";
import {
  beginDownload,
  continueDownload,
  fetchVideoMeta,
  isValidBitrate,
} from "./server/savenow.ts";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === "production";

interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();

function createRateLimiter(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = (req.ip || req.socket.remoteAddress || "unknown").toString();
    const key = `${req.path}:${ip}`;
    const now = Date.now();

    if (rateBuckets.size > 2000) {
      for (const [entryKey, bucket] of rateBuckets) {
        if (bucket.resetAt <= now) rateBuckets.delete(entryKey);
      }
    }

    const existing = rateBuckets.get(key);
    if (!existing || existing.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    if (existing.count >= maxRequests) {
      res.status(429).json({ error: "Too many requests. Wait a moment and try again." });
      return;
    }

    existing.count += 1;
    next();
  };
}

function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid JSON request body.");
  }
  return value as Record<string, unknown>;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });

  app.use(express.json({ limit: "32kb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, formats: FORMATS.length });
  });

  app.get("/api/formats", (_req, res) => {
    res.json({ formats: FORMATS, audioBitrates: AUDIO_BITRATES });
  });

  app.post("/api/meta", createRateLimiter(30, 60_000), async (req, res) => {
    try {
      const body = asObject(req.body);
      const url = typeof body.url === "string" ? body.url.trim() : "";
      if (!url || url.length > 500) {
        res.status(400).json({ error: "Provide a valid YouTube link." });
        return;
      }
      const meta = await fetchVideoMeta(url);
      res.json(meta);
    } catch (error) {
      res.status(400).json({ error: errorMessage(error, "Could not fetch video details.") });
    }
  });

  app.post("/api/download/start", createRateLimiter(15, 60_000), async (req, res) => {
    try {
      const body = asObject(req.body);
      const url = typeof body.url === "string" ? body.url.trim() : "";
      const format = typeof body.format === "string" ? body.format.trim() : "";

      if (!url || url.length > 500) {
        res.status(400).json({ error: "Paste a valid YouTube link." });
        return;
      }
      if (!FORMAT_IDS.has(format)) {
        res.status(400).json({ error: "Pick a format from the list." });
        return;
      }

      let audioQuality: AudioBitrate | undefined;
      if (body.audioQuality != null && body.audioQuality !== "") {
        if (!isValidBitrate(body.audioQuality)) {
          res.status(400).json({ error: "Pick an MP3 bitrate of 128, 192, 256, or 320." });
          return;
        }
        audioQuality = Number(body.audioQuality) as AudioBitrate;
      }

      const apiKey = typeof body.apiKey === "string" ? body.apiKey : undefined;
      const snapshot = await beginDownload({
        url,
        format,
        audioQuality,
        extended: body.extended === true,
        apiKey,
      });
      res.json(snapshot);
    } catch (error) {
      res.status(400).json({ error: errorMessage(error, "Could not start the conversion.") });
    }
  });

  app.post("/api/download/poll", createRateLimiter(90, 60_000), async (req, res) => {
    try {
      const body = asObject(req.body);
      const progressId = typeof body.progressId === "string" ? body.progressId.trim() : "";
      if (!/^[A-Za-z0-9_-]{6,80}$/.test(progressId)) {
        res.status(400).json({ error: "That conversion job is not valid." });
        return;
      }

      const progressHost =
        typeof body.progressHost === "string" && body.progressHost.trim()
          ? body.progressHost.trim()
          : undefined;

      const snapshot = await continueDownload(progressId, progressHost);
      res.json(snapshot);
    } catch (error) {
      res.status(400).json({ error: errorMessage(error, "Could not check conversion progress.") });
    }
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API route not found." });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    const indexHtml = path.join(distDir, "index.html");
    app.use(express.static(distDir, { index: false }));
    app.use((_req, res) => {
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send("Build output not found. Run npm run build first.");
      }
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Cinder server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start Cinder server:", err);
  process.exit(1);
});
