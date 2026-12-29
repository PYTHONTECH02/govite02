const ALLOWED_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "youtu.be",
  "www.youtu.be",
]);

const RAW_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const LOOSE_ID_RE = /^[\w-]{6,20}$/;

export interface YoutubeLink {
  id: string;
  url: string;
  originalUrl: string;
  sourceKind: "watch" | "shorts" | "live" | "embed" | "short-url" | "id";
}

export function youtubeThumbnailUrl(
  id: string,
  quality: "mqdefault" | "hqdefault" | "sddefault" | "maxresdefault" = "hqdefault",
): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(id)}/${quality}.jpg`;
}

export function parseYoutubeUrl(raw: string): YoutubeLink | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return null;

  if (RAW_ID_RE.test(trimmed)) {
    const canonical = `https://www.youtube.com/watch?v=${trimmed}`;
    return { id: trimmed, url: canonical, originalUrl: canonical, sourceKind: "id" };
  }

  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withProto);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) return null;

  let id = "";
  let sourceKind: YoutubeLink["sourceKind"] = "watch";

  if (host === "youtu.be" || host === "www.youtu.be") {
    id = parsed.pathname.split("/").filter(Boolean)[0] ?? "";
    sourceKind = "short-url";
  } else if (parsed.pathname === "/watch" || parsed.pathname === "/watch/") {
    id = parsed.searchParams.get("v") ?? "";
    sourceKind = "watch";
  } else {
    const match = parsed.pathname.match(/^\/(shorts|embed|live|v)\/([^/?#]+)/);
    if (match) {
      id = match[2] ?? "";
      const segment = match[1];
      sourceKind = segment === "shorts" || segment === "live" || segment === "embed" ? segment : "watch";
    }
  }

  if (!LOOSE_ID_RE.test(id)) return null;

  parsed.protocol = "https:";
  parsed.hash = "";

  return {
    id,
    url: `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`,
    originalUrl: parsed.toString(),
    sourceKind,
  };
}

export function isSafeHttpsUrl(raw: string | null | undefined): raw is string {
  if (!raw || typeof raw !== "string") return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}
