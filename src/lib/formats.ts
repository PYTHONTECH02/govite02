export type MediaKind = "audio" | "video";
export type VideoContainer = "mp4" | "mov" | "webm";
export type FormatGroup = "audio" | VideoContainer;

export interface FormatOption {
  id: string;
  label: string;
  detail: string;
  codec: string;
  note: string;
  recommended?: boolean;
  kind: MediaKind;
  group: FormatGroup;
}

export const FORMATS: FormatOption[] = [
  { id: "mp3", label: "MP3", detail: "128–320 kbps", codec: "MPEG-1", note: "Universal audio playback", recommended: true, kind: "audio", group: "audio" },
  { id: "m4a", label: "M4A", detail: "AAC", codec: "AAC-LC", note: "Compact for phones and tablets", kind: "audio", group: "audio" },
  { id: "aac", label: "AAC", detail: "ADTS", codec: "AAC", note: "Raw broadcast audio stream", kind: "audio", group: "audio" },
  { id: "flac", label: "FLAC", detail: "Lossless", codec: "24-bit", note: "Archive-grade lossless audio", recommended: true, kind: "audio", group: "audio" },
  { id: "opus", label: "Opus", detail: "Audio", codec: "Opus", note: "Efficient voice and music", kind: "audio", group: "audio" },
  { id: "ogg", label: "OGG", detail: "Vorbis", codec: "Vorbis", note: "Open container for desktop", kind: "audio", group: "audio" },
  { id: "wav", label: "WAV", detail: "PCM", codec: "Uncompressed", note: "Direct edit-ready timeline audio", kind: "audio", group: "audio" },
  { id: "webm", label: "WebM", detail: "Opus", codec: "Opus", note: "Browser-native audio wrapper", kind: "audio", group: "audio" },

  { id: "144", label: "144p", detail: "MP4", codec: "H.264", note: "Minimal data saver", kind: "video", group: "mp4" },
  { id: "240", label: "240p", detail: "MP4", codec: "H.264", note: "Lightweight reference clip", kind: "video", group: "mp4" },
  { id: "360", label: "360p", detail: "MP4", codec: "H.264", note: "Fast low-bandwidth download", kind: "video", group: "mp4" },
  { id: "480", label: "480p", detail: "MP4", codec: "H.264", note: "Standard definition", kind: "video", group: "mp4" },
  { id: "720", label: "720p", detail: "MP4", codec: "H.264 HD", note: "Balanced file size and clarity", kind: "video", group: "mp4" },
  { id: "1080", label: "1080p", detail: "MP4", codec: "Full HD", note: "Best default for most screens", recommended: true, kind: "video", group: "mp4" },
  { id: "1440", label: "1440p", detail: "MP4", codec: "2K QHD", note: "Sharp desktop resolution", kind: "video", group: "mp4" },
  { id: "mp44k", label: "4K", detail: "MP4", codec: "UHD", note: "Large 2160p archive file", kind: "video", group: "mp4" },
  { id: "mp48k", label: "8K", detail: "MP4", codec: "4320p", note: "Highest available MP4 master", kind: "video", group: "mp4" },

  { id: "MOV360", label: "360p", detail: "MOV", codec: "QuickTime", note: "Small editing proxy", kind: "video", group: "mov" },
  { id: "MOV480", label: "480p", detail: "MOV", codec: "QuickTime", note: "SD QuickTime clip", kind: "video", group: "mov" },
  { id: "MOV720", label: "720p", detail: "MOV", codec: "QuickTime", note: "HD editing draft", kind: "video", group: "mov" },
  { id: "MOV1080", label: "1080p", detail: "MOV", codec: "QuickTime", note: "Full HD for NLE timelines", recommended: true, kind: "video", group: "mov" },
  { id: "MOV1440", label: "1440p", detail: "MOV", codec: "QuickTime", note: "2K QuickTime export", kind: "video", group: "mov" },

  { id: "4k", label: "4K", detail: "WebM", codec: "VP9", note: "Modern high-efficiency UHD", recommended: true, kind: "video", group: "webm" },
  { id: "8k", label: "8K", detail: "WebM", codec: "VP9", note: "Maximum VP9 master quality", kind: "video", group: "webm" },
];

export const FORMAT_IDS = new Set(FORMATS.map((item) => item.id));

export const AUDIO_BITRATES = [128, 192, 256, 320] as const;
export type AudioBitrate = (typeof AUDIO_BITRATES)[number];

export const VIDEO_CONTAINERS: readonly { id: VideoContainer; label: string }[] = [
  { id: "mp4", label: "MP4" },
  { id: "mov", label: "MOV" },
  { id: "webm", label: "WebM" },
];

export const QUICK_PRESETS: readonly { formatId: string; label: string }[] = [
  { formatId: "1080", label: "1080p MP4" },
  { formatId: "720", label: "720p MP4" },
  { formatId: "mp3", label: "MP3 320k" },
  { formatId: "flac", label: "FLAC" },
];

export function formatById(id: string): FormatOption | null {
  return FORMATS.find((item) => item.id === id) ?? null;
}

export function formatDisplayName(option: FormatOption): string {
  return option.kind === "audio"
    ? `${option.label} · ${option.detail}`
    : `${option.label} ${option.detail}`;
}
