import type { DownloadRequest, DownloadSnapshot, VideoMeta } from "./types.ts";

async function postJson<T>(endpoint: string, payload: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });

  const text = await response.text();
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const message =
      (parsed && typeof parsed.error === "string" && parsed.error) ||
      `Request failed (HTTP ${response.status}).`;
    throw new Error(message);
  }

  if (!parsed) {
    throw new Error("The server returned an unexpected response.");
  }

  return parsed as T;
}

export function lookupVideoMeta(url: string, signal?: AbortSignal): Promise<VideoMeta> {
  return postJson<VideoMeta>("/api/meta", { url }, signal);
}

export function startDownload(
  request: DownloadRequest,
  signal?: AbortSignal,
): Promise<DownloadSnapshot> {
  return postJson<DownloadSnapshot>("/api/download/start", request, signal);
}

export function pollDownload(
  progressId: string,
  progressHost?: string,
  signal?: AbortSignal,
): Promise<DownloadSnapshot> {
  return postJson<DownloadSnapshot>(
    "/api/download/poll",
    { progressId, progressHost },
    signal,
  );
}
