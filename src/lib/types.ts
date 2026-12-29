import type { AudioBitrate, MediaKind } from "./formats.ts";

export interface VideoMeta {
  id: string;
  title: string;
  authorName: string | null;
  thumbnail: string;
}

export interface DownloadSnapshot {
  status: "working" | "ready" | "failed";
  title: string | null;
  thumbnail: string | null;
  formatLabel: string | null;
  text: string | null;
  progress: number;
  downloadUrl: string | null;
  progressId: string | null;
  progressHost: string | null;
}

export interface DownloadRequest {
  url: string;
  format: string;
  audioQuality?: AudioBitrate;
  extended?: boolean;
  apiKey?: string;
}

export interface HistoryItem {
  id: string;
  videoId: string;
  youtubeUrl: string;
  title: string;
  thumbnail: string;
  formatId: string;
  formatLabel: string;
  kind: MediaKind;
  downloadUrl: string;
  at: number;
}
