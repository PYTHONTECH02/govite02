import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { FORMAT_IDS, type AudioBitrate } from "../src/lib/formats.ts";
import type { DownloadRequest, DownloadSnapshot, VideoMeta } from "../src/lib/types.ts";
import { parseYoutubeUrl, youtubeThumbnailUrl } from "../src/lib/youtube.ts";

const DEFAULT_HOST = "https://p.savenow.to";
const DEFAULT_PUBLIC_CLIENT_KEY = "dfcb6d76f2f6a9894gjkege8a4ab232222";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";

const SITE_HEADERS: Record<string, string> = {
  "User-Agent": USER_AGENT,
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9",
  Origin: "https://savenow.to",
  Referer: "https://savenow.to/en/",
  "sec-ch-ua": '"Chromium";v="134", "Not:A-Brand";v="24", "Google Chrome";v="134"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"Windows"',
  "sec-fetch-dest": "empty",
  "sec-fetch-mode": "cors",
  "sec-fetch-site": "same-site",
};

interface UpstreamResponse {
  id?: string;
  success?: boolean | number;
  download_url?: string;
  progress_url?: string;
  progress?: number | string;
  title?: string;
  text?: string;
  message?: string;
  error?: string | { message?: string };
  format?: string;
  full_format?: string;
  thumbnail_url?: string;
  info?: { title?: string; image?: string };
}

let cachedToken: string | null = null;
let cachedTokenExp = 0;
let inflightTokenPromise: Promise<string> | null = null;

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function clearToken(): void {
  cachedToken = null;
  cachedTokenExp = 0;
}

function humanizeError(rawMessage: string, status: number): string {
  const lower = rawMessage.toLowerCase();
  if (lower.includes("private") || lower.includes("unavailable")) {
    return "This video is private or unavailable.";
  }
  if (lower.includes("duration") || lower.includes("too long") || lower.includes("length")) {
    return 'Video exceeds the duration cap for this quality. Try enabling "Allow long videos" or pick a lower resolution.';
  }
  if (status === 429 || lower.includes("rate limit") || lower.includes("too many")) {
    return "The conversion service is busy right now. Wait a few seconds and retry.";
  }
  return rawMessage.slice(0, 220);
}

async function parseJsonSafe<T>(response: Response, context: string): Promise<T> {
  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    if (!response.ok) {
      throw new Error(`${context} failed (HTTP ${response.status}).`);
    }
    throw new Error(`${context} returned an unexpected non-JSON response.`);
  }
}

async function readUpstreamJson(response: Response): Promise<UpstreamResponse> {
  const body = await parseJsonSafe<UpstreamResponse>(response, "The conversion service");
  if (!response.ok || body.success === false) {
    const raw =
      body.message ||
      (typeof body.error === "string" ? body.error : body.error?.message) ||
      body.text ||
      `The conversion service failed (${response.status}).`;
    throw new Error(humanizeError(String(raw), response.status));
  }
  return body;
}

async function solvePow(salt: string, difficulty: number): Promise<number> {
  const prefix = "0".repeat(difficulty);
  for (let nonce = 0; nonce <= 2_000_000; nonce += 1) {
    if (sha256Hex(`${salt}:${nonce}`).startsWith(prefix)) {
      return nonce;
    }
    if (nonce > 0 && nonce % 4000 === 0) {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }
  throw new Error("The download gate took too long. Please try again.");
}

async function ensureToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedToken && cachedTokenExp - 30_000 > Date.now()) {
    return cachedToken;
  }
  if (forceRefresh) clearToken();
  if (inflightTokenPromise) return inflightTokenPromise;

  inflightTokenPromise = (async () => {
    const challengeRes = await fetch(`${DEFAULT_HOST}/api/pow/challenge`, {
      headers: SITE_HEADERS,
      signal: AbortSignal.timeout(20_000),
    });
    const challenge = await parseJsonSafe<{
      salt?: string;
      difficulty?: number;
      expires_at?: number;
      signature?: string;
    }>(challengeRes, "The download gate");

    if (!challengeRes.ok || !challenge.salt || !challenge.signature) {
      throw new Error("Could not connect to the conversion gate. Try again.");
    }

    const difficulty = Number(challenge.difficulty || 0);
    if (!Number.isInteger(difficulty) || difficulty < 0 || difficulty > 6) {
      throw new Error("The conversion gate requested an unsupported proof.");
    }

    const nonce = await solvePow(challenge.salt, difficulty);

    const verifyRes = await fetch(`${DEFAULT_HOST}/api/pow/verify`, {
      method: "POST",
      headers: { ...SITE_HEADERS, "Content-Type": "application/json" },
      body: JSON.stringify({
        salt: challenge.salt,
        difficulty: challenge.difficulty,
        expires_at: challenge.expires_at,
        signature: challenge.signature,
        nonce,
      }),
      signal: AbortSignal.timeout(20_000),
    });

    const verified = await parseJsonSafe<{
      success?: boolean;
      token?: string;
      expires_at?: number;
    }>(verifyRes, "The download gate verification");

    if (!verifyRes.ok || !verified.success || !verified.token) {
      throw new Error("The conversion gate rejected the request. Try again.");
    }

    cachedToken = verified.token;
    const rawExp = Number(verified.expires_at || 0);
    cachedTokenExp =
      rawExp > 0 ? (rawExp > 1e12 ? rawExp : rawExp * 1000) : Date.now() + 5 * 60_000;
    return cachedToken;
  })().finally(() => {
    inflightTokenPromise = null;
  });

  return inflightTokenPromise;
}

async function getJson(url: string): Promise<UpstreamResponse> {
  let auth = await ensureToken();
  let response = await fetch(url, {
    headers: { ...SITE_HEADERS, Authorization: `Bearer ${auth}` },
    signal: AbortSignal.timeout(25_000),
  });

  if (response.status === 401 || response.status === 403) {
    auth = await ensureToken(true);
    response = await fetch(url, {
      headers: { ...SITE_HEADERS, Authorization: `Bearer ${auth}` },
      signal: AbortSignal.timeout(25_000),
    });
  }

  return readUpstreamJson(response);
}

function resolveApiKey(userKey: string | undefined): string {
  const trimmed = (userKey ?? "").trim();
  if (trimmed) {
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(trimmed)) {
      throw new Error("API key should be 8–100 letters, numbers, dashes, or underscores.");
    }
    return trimmed;
  }
  const envKey = (process.env.SAVENOW_API_KEY ?? "").trim();
  return envKey || DEFAULT_PUBLIC_CLIENT_KEY;
}

function isPrivateIpv4(host: string): boolean {
  const parts = host.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  const ipVersion = isIP(host);
  if (ipVersion === 4) {
    return isPrivateIpv4(host);
  }
  if (ipVersion === 6) {
    if (
      host === "::" ||
      host === "::1" ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("fe80")
    ) {
      return true;
    }
    // Check IPv4-mapped IPv6 addresses (e.g., ::ffff:127.0.0.1)
    if (host.startsWith("::ffff:")) {
      const mapped = host.slice(7);
      if (isIP(mapped) === 4) return isPrivateIpv4(mapped);
    }
  }
  return false;
}

function safeDownloadUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (isPrivateOrLoopbackHost(parsed.hostname)) return null;
  return parsed.toString();
}

function isSavenowHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "savenow.to" || host.endsWith(".savenow.to");
}

function safeProgressTarget(
  rawUrl: unknown,
  rawId: unknown,
  fallbackId: string | null,
  fallbackHost: string | null,
): { progressId: string | null; progressHost: string | null } {
  if (typeof rawUrl === "string" && rawUrl.trim()) {
    try {
      const parsed = rawUrl.startsWith("/")
        ? new URL(rawUrl, DEFAULT_HOST)
        : new URL(rawUrl);
      if (parsed.protocol === "https:" && isSavenowHost(parsed.hostname)) {
        const id = parsed.searchParams.get("id") ?? "";
        if (/^[A-Za-z0-9_-]{6,80}$/.test(id)) {
          return { progressId: id, progressHost: parsed.origin };
        }
      }
    } catch {
      /* ignore malformed upstream URL and fall through */
    }
  }

  if (typeof rawId === "string" && /^[A-Za-z0-9_-]{6,80}$/.test(rawId)) {
    return { progressId: rawId, progressHost: fallbackHost ?? DEFAULT_HOST };
  }

  if (fallbackId && /^[A-Za-z0-9_-]{6,80}$/.test(fallbackId)) {
    return { progressId: fallbackId, progressHost: fallbackHost ?? DEFAULT_HOST };
  }

  return { progressId: null, progressHost: null };
}

function validProgressOrigin(rawOrigin: string | null | undefined): string {
  if (!rawOrigin) return DEFAULT_HOST;
  try {
    const parsed = new URL(rawOrigin);
    if (parsed.protocol === "https:" && isSavenowHost(parsed.hostname)) {
      return parsed.origin;
    }
  } catch {
    /* ignore */
  }
  return DEFAULT_HOST;
}

function buildSnapshot(
  body: UpstreamResponse,
  fallbackId: string | null,
  fallbackHost: string | null,
): DownloadSnapshot {
  const downloadUrl = safeDownloadUrl(body.download_url);
  const { progressId, progressHost } = safeProgressTarget(
    body.progress_url,
    body.id,
    fallbackId,
    fallbackHost,
  );
  const progress = Number(body.progress ?? 0);
  const title = body.title || body.info?.title || null;
  const thumbnail = safeDownloadUrl(body.thumbnail_url || body.info?.image);
  const formatLabel = body.full_format || body.format || null;
  const text = body.text || null;

  if (downloadUrl) {
    return {
      status: "ready",
      title,
      thumbnail,
      formatLabel,
      text: text || "Ready to save",
      progress: 1000,
      downloadUrl,
      progressId,
      progressHost,
    };
  }

  if (Number.isFinite(progress) && progress >= 1000) {
    return {
      status: "failed",
      title,
      thumbnail,
      formatLabel,
      text: text || "Processing finished, but no download link was returned.",
      progress,
      downloadUrl: null,
      progressId,
      progressHost,
    };
  }

  if (!progressId) {
    return {
      status: "failed",
      title,
      thumbnail,
      formatLabel,
      text: text || "The service did not return a valid conversion job.",
      progress: Number.isFinite(progress) ? progress : 0,
      downloadUrl: null,
      progressId: null,
      progressHost: null,
    };
  }

  return {
    status: "working",
    title,
    thumbnail,
    formatLabel,
    text: text || "Preparing",
    progress: Number.isFinite(progress) ? progress : 0,
    downloadUrl: null,
    progressId,
    progressHost,
  };
}

export async function fetchVideoMeta(rawUrl: string): Promise<VideoMeta> {
  const link = parseYoutubeUrl(rawUrl);
  if (!link) throw new Error("Paste a valid YouTube link.");

  const fallback: VideoMeta = {
    id: link.id,
    title: `YouTube Video (${link.id})`,
    authorName: null,
    thumbnail: youtubeThumbnailUrl(link.id, "hqdefault"),
  };

  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(link.url)}&format=json`;
    const response = await fetch(oembedUrl, {
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(6_000),
    });
    if (!response.ok) return fallback;
    const data = (await response.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    const thumb = safeDownloadUrl(data.thumbnail_url);
    return {
      id: link.id,
      title: data.title?.trim() || fallback.title,
      authorName: data.author_name?.trim() || null,
      thumbnail: thumb || fallback.thumbnail,
    };
  } catch {
    return fallback;
  }
}

export async function beginDownload(input: DownloadRequest): Promise<DownloadSnapshot> {
  const link = parseYoutubeUrl(input.url);
  if (!link) throw new Error("Paste a valid YouTube link — watch, shorts, live, or youtu.be.");
  if (!FORMAT_IDS.has(input.format)) throw new Error("Pick a format from the list.");

  const key = resolveApiKey(input.apiKey);
  const params = new URLSearchParams({
    url: link.url,
    format: input.format,
    apikey: key,
  });

  if (input.format === "mp3" && input.audioQuality) {
    params.set("audio_quality", String(input.audioQuality));
  }
  if (input.extended) {
    params.set("allow_extended_duration", "1");
  }

  const body = await getJson(`${DEFAULT_HOST}/api/v2/download?${params.toString()}`);
  return buildSnapshot(body, null, DEFAULT_HOST);
}

export async function continueDownload(
  progressId: string,
  progressHost?: string | null,
): Promise<DownloadSnapshot> {
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(progressId)) {
    throw new Error("That conversion job identifier is not valid.");
  }
  const origin = validProgressOrigin(progressHost);
  const body = await getJson(`${origin}/api/progress?id=${encodeURIComponent(progressId)}`);
  return buildSnapshot(body, progressId, origin);
}

export function isValidBitrate(value: unknown): value is AudioBitrate {
  const num = Number(value);
  return num === 128 || num === 192 || num === 256 || num === 320;
}
