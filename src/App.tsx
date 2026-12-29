/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AudioLines,
  Clapperboard,
  ClipboardPaste,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  LoaderCircle,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { JobStatusCard, type JobPhase, type JobView } from "./components/JobStatusCard.tsx";
import { MediaThumb } from "./components/MediaThumb.tsx";
import { lookupVideoMeta, pollDownload, startDownload } from "./lib/api.ts";
import {
  AUDIO_BITRATES,
  FORMATS,
  QUICK_PRESETS,
  VIDEO_CONTAINERS,
  formatById,
  formatDisplayName,
  type AudioBitrate,
  type FormatOption,
  type MediaKind,
  type VideoContainer,
} from "./lib/formats.ts";
import type { VideoMeta } from "./lib/types.ts";
import { parseYoutubeUrl, youtubeThumbnailUrl } from "./lib/youtube.ts";

const PREFS_KEY = "cinder.prefs.v1";

interface SavedPrefs {
  formatId?: string;
  bitrate?: AudioBitrate;
  extended?: boolean;
}

function loadPrefs(): SavedPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as SavedPrefs;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function savePrefs(prefs: SavedPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore storage quota errors */
  }
}

function getErrorText(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return "The conversion could not start. Please try again.";
}

const SOURCE_LABELS: Record<string, string> = {
  watch: "YouTube video",
  shorts: "YouTube Short",
  live: "Live stream",
  embed: "Embedded video",
  "short-url": "youtu.be link",
  id: "Video ID",
};

export default function App() {
  const [rawUrl, setRawUrl] = useState("");
  const [kind, setKind] = useState<MediaKind>("video");
  const [container, setContainer] = useState<VideoContainer>("mp4");
  const [formatId, setFormatId] = useState("1080");
  const [bitrate, setBitrate] = useState<AudioBitrate>(320);
  const [extended, setExtended] = useState(false);
  const [customKey, setCustomKey] = useState("");
  const [showKey, setShowKey] = useState(false);

  const [meta, setMeta] = useState<VideoMeta | null>(null);
  const [metaLoading, setMetaLoading] = useState(false);

  const [phase, setPhase] = useState<JobPhase>("idle");
  const [job, setJob] = useState<JobView>({
    title: null,
    thumbnail: null,
    formatLabel: null,
    kind: "video",
    text: null,
    progress: 0,
    downloadUrl: null,
  });
  const [error, setError] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [copied, setCopied] = useState(false);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const runCounter = useRef(0);
  const activeAbort = useRef<AbortController | null>(null);

  useEffect(() => {
    const prefs = loadPrefs();
    if (prefs.formatId) {
      const opt = formatById(prefs.formatId);
      if (opt) {
        setFormatId(opt.id);
        setKind(opt.kind);
        if (opt.group !== "audio") setContainer(opt.group);
      }
    }
    if (prefs.bitrate && AUDIO_BITRATES.includes(prefs.bitrate)) {
      setBitrate(prefs.bitrate);
    }
    if (typeof prefs.extended === "boolean") {
      setExtended(prefs.extended);
    }
  }, []);

  useEffect(() => {
    savePrefs({ formatId, bitrate, extended });
  }, [formatId, bitrate, extended]);

  const link = useMemo(() => parseYoutubeUrl(rawUrl), [rawUrl]);
  const selected = formatById(formatId) ?? FORMATS.find((item) => item.id === "1080") ?? FORMATS[0];

  useEffect(() => {
    if (!link) {
      setMeta(null);
      setMetaLoading(false);
      return;
    }

    const controller = new AbortController();
    setMetaLoading(true);

    const timer = window.setTimeout(async () => {
      try {
        const result = await lookupVideoMeta(link.url, controller.signal);
        if (!controller.signal.aborted) {
          setMeta(result);
        }
      } catch {
        if (!controller.signal.aborted) {
          setMeta({
            id: link.id,
            title: `YouTube Video (${link.id})`,
            authorName: null,
            thumbnail: youtubeThumbnailUrl(link.id, "hqdefault"),
          });
        }
      } finally {
        if (!controller.signal.aborted) {
          setMetaLoading(false);
        }
      }
    }, 220);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [link?.id, link?.url]);

  useEffect(() => {
    if (phase !== "working") {
      setElapsedSec(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    return () => {
      activeAbort.current?.abort();
    };
  }, []);

  const selectFormat = useCallback((id: string) => {
    const option = formatById(id);
    if (!option) return;
    setKind(option.kind);
    if (option.group !== "audio") setContainer(option.group);
    setFormatId(option.id);
  }, []);

  function chooseKind(next: MediaKind) {
    setKind(next);
    if (next === "audio") {
      if (selected.kind !== "audio") setFormatId("mp3");
    } else if (selected.kind !== "video") {
      const first = FORMATS.find((item) => item.group === container);
      setFormatId(container === "mp4" ? "1080" : (first?.id ?? "1080"));
    }
  }

  function chooseContainer(next: VideoContainer) {
    setKind("video");
    setContainer(next);
    if (selected.group !== next) {
      if (next === "mp4") setFormatId("1080");
      else if (next === "mov") setFormatId("MOV1080");
      else setFormatId("4k");
    }
  }

  async function pasteFromClipboard() {
    setPasteNotice(null);
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) {
        setRawUrl(text.trim());
        inputRef.current?.focus();
      } else {
        setPasteNotice("Clipboard is empty.");
        inputRef.current?.focus();
      }
    } catch {
      setPasteNotice("Paste directly into the box below.");
      inputRef.current?.focus();
    }
  }

  async function executeDownload() {
    if (!link) {
      setPhase("error");
      setError("Paste a valid YouTube link — watch page, Short, live stream, or youtu.be URL.");
      setJob({
        title: "Valid link needed",
        thumbnail: null,
        formatLabel: formatDisplayName(selected),
        kind: selected.kind,
        text: "Enter a YouTube URL to begin.",
        progress: 0,
        downloadUrl: null,
      });
      inputRef.current?.focus();
      return;
    }

    activeAbort.current?.abort();
    const controller = new AbortController();
    activeAbort.current = controller;

    const jobRunId = runCounter.current + 1;
    runCounter.current = jobRunId;
    const requestedLabel = formatDisplayName(selected);
    const previewTitle = meta?.title ?? null;
    const previewThumb = meta?.thumbnail ?? youtubeThumbnailUrl(link.id, "hqdefault");

    setPhase("working");
    setError(null);
    setCopied(false);
    setJob({
      title: previewTitle,
      thumbnail: previewThumb,
      formatLabel: requestedLabel,
      kind: selected.kind,
      text: "Requesting conversion",
      progress: 4,
      downloadUrl: null,
    });

    try {
      let snap = await startDownload(
        {
          url: link.url,
          format: selected.id,
          audioQuality: selected.id === "mp3" ? bitrate : undefined,
          extended,
          apiKey: customKey.trim() || undefined,
        },
        controller.signal,
      );
      if (runCounter.current !== jobRunId) return;

      let polls = 0;
      while (snap.status === "working" && snap.progressId && polls < 90) {
        setJob({
          title: snap.title ?? previewTitle,
          thumbnail: snap.thumbnail ?? previewThumb,
          formatLabel: snap.formatLabel ?? requestedLabel,
          kind: selected.kind,
          text: snap.text || "Converting media",
          progress: snap.progress,
          downloadUrl: null,
        });

        await new Promise<void>((resolve, reject) => {
          const timeoutId = window.setTimeout(resolve, 1800);
          controller.signal.addEventListener(
            "abort",
            () => {
              window.clearTimeout(timeoutId);
              reject(new DOMException("Aborted", "AbortError"));
            },
            { once: true },
          );
        });
        if (runCounter.current !== jobRunId) return;

        snap = await pollDownload(
          snap.progressId,
          snap.progressHost ?? undefined,
          controller.signal,
        );
        polls += 1;
      }

      if (runCounter.current !== jobRunId) return;

      if (snap.status !== "ready" || !snap.downloadUrl) {
        const message =
          snap.status === "working"
            ? "Still preparing after several minutes. Retry or choose a lighter quality."
            : snap.text || "No download link came back. Try another quality.";
        setPhase("error");
        setError(message);
        setJob({
          title: snap.title ?? previewTitle,
          thumbnail: snap.thumbnail ?? previewThumb,
          formatLabel: snap.formatLabel ?? requestedLabel,
          kind: selected.kind,
          text: snap.text || "Conversion stopped",
          progress: snap.progress,
          downloadUrl: null,
        });
        return;
      }

      setPhase("ready");
      setJob({
        title: snap.title || previewTitle || "YouTube video",
        thumbnail: snap.thumbnail || previewThumb,
        formatLabel: snap.formatLabel || requestedLabel,
        kind: selected.kind,
        text: "Ready to save",
        progress: 1000,
        downloadUrl: snap.downloadUrl,
      });
    } catch (err) {
      if (runCounter.current !== jobRunId) return;
      if (err instanceof DOMException && err.name === "AbortError") return;
      setPhase("error");
      setError(getErrorText(err));
      setJob((prev) => ({
        ...prev,
        text: "Conversion interrupted",
      }));
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void executeDownload();
  }

  function handleCancel() {
    runCounter.current += 1;
    activeAbort.current?.abort();
    setPhase("idle");
    setError(null);
  }

  function handleDismiss() {
    setPhase("idle");
    setError(null);
  }

  async function handleCopyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      setCopied(false);
    }
  }

  const visibleFormats: FormatOption[] =
    kind === "audio"
      ? FORMATS.filter((item) => item.group === "audio")
      : FORMATS.filter((item) => item.group === container);

  const hasCustomKey = customKey.trim().length > 0;
  const actionLabel =
    selected.id === "mp3"
      ? `Prepare MP3 ${bitrate}k`
      : selected.kind === "audio"
        ? `Prepare ${selected.label}`
        : `Prepare ${selected.label} ${selected.detail}`;

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-clip bg-bg text-fg">
      <div
        className="pointer-events-none fixed inset-x-0 top-0 h-[440px] bg-[radial-gradient(ellipse_60%_50%_at_50%_-10%,rgba(228,87,46,0.14),transparent_70%)]"
        aria-hidden="true"
      />

      <header className="sticky top-0 z-30 border-b border-line/80 bg-bg/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-4 px-5 py-3.5">
          <a
            href="#top"
            className="font-display text-xl leading-none font-semibold tracking-tight text-fg whitespace-nowrap shrink-0"
          >
            Cinder
          </a>

          <button
            type="button"
            onClick={() => void pasteFromClipboard()}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-surface-2 px-4 text-xs font-semibold text-fg whitespace-nowrap shrink-0 transition-colors hover:bg-surface-hover"
          >
            <ClipboardPaste className="size-3.5" aria-hidden="true" />
            Paste link
          </button>
        </div>
      </header>

      <main
        id="top"
        className="relative mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-5 py-10 sm:py-16"
      >
        <div className="text-center">
          <h1 className="mx-auto max-w-xl font-display text-4xl leading-[1.08] font-normal tracking-tight text-fg [text-wrap:balance] sm:text-5xl">
            Download YouTube in any format.
          </h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted sm:text-base">
            Paste a link, pick video or audio, and save your file in seconds.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && phase !== "working") {
              event.preventDefault();
              void executeDownload();
            }
          }}
          className="mt-8 rounded-2xl border border-line bg-surface p-5 shadow-2xl shadow-black/35 sm:p-7"
        >
          <div>
            <label htmlFor="video-url" className="text-sm font-medium text-fg">
              Video link
            </label>

            <div className="mt-2.5 flex items-center gap-2.5 rounded-xl border border-line bg-bg px-4 transition-colors focus-within:border-ember">
              <Link2 className="size-4 shrink-0 text-muted" aria-hidden="true" />
              <input
                ref={inputRef}
                id="video-url"
                name="url"
                value={rawUrl}
                onChange={(event) => {
                  setRawUrl(event.target.value);
                  setPasteNotice(null);
                }}
                placeholder="Paste youtube.com, youtu.be, or Shorts link"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                className="h-14 min-w-0 flex-1 bg-transparent text-base text-fg outline-none placeholder:text-muted/60"
              />
              {rawUrl ? (
                <button
                  type="button"
                  onClick={() => {
                    setRawUrl("");
                    setPasteNotice(null);
                    inputRef.current?.focus();
                  }}
                  aria-label="Clear link"
                  className="grid size-9 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-fg"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void pasteFromClipboard()}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-surface-2 px-3 text-xs font-medium text-fg whitespace-nowrap transition-colors hover:bg-surface-hover"
                >
                  <ClipboardPaste className="size-3.5" aria-hidden="true" />
                  Paste
                </button>
              )}
            </div>

            {pasteNotice ? <p className="mt-2 text-xs text-muted">{pasteNotice}</p> : null}

            {rawUrl.trim() && !link ? (
              <p className="mt-2 text-sm text-ember">
                Enter a valid youtube.com, youtu.be, Shorts link, or 11-character video ID.
              </p>
            ) : null}
          </div>

          {link ? (
            <div className="mt-4 flex items-center gap-4 border-t border-line pt-4">
              <MediaThumb
                src={meta?.thumbnail ?? youtubeThumbnailUrl(link.id, "hqdefault")}
                alt={meta?.title ? `Preview thumbnail for ${meta.title}` : "YouTube thumbnail"}
                kind={selected.kind}
                className="h-16 w-28 rounded-lg"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs text-muted">
                  {metaLoading
                    ? "Loading preview…"
                    : meta?.authorName || SOURCE_LABELS[link.sourceKind] || "YouTube video"}
                </p>
                <p className="mt-0.5 truncate text-sm font-medium text-fg sm:text-base">
                  {meta?.title ?? `Video ${link.id}`}
                </p>
              </div>
            </div>
          ) : null}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-2.5">
            <span className="text-xs font-medium text-muted">Quick picks</span>
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Quick presets">
              {QUICK_PRESETS.map((preset) => {
                const active = selected.id === preset.formatId;
                return (
                  <button
                    key={preset.formatId}
                    type="button"
                    onClick={() => selectFormat(preset.formatId)}
                    className={`h-8 rounded-lg px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? "bg-fg text-bg"
                        : "bg-surface-2 text-muted hover:bg-surface-hover hover:text-fg"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className="mt-5 grid grid-cols-2 gap-1.5 rounded-xl border border-line bg-bg p-1"
            role="radiogroup"
            aria-label="Media type"
          >
            <button
              type="button"
              role="radio"
              aria-checked={kind === "video"}
              onClick={() => chooseKind("video")}
              className={`inline-flex h-11 items-center justify-center gap-2 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors ${
                kind === "video"
                  ? "bg-surface-2 text-fg shadow-sm"
                  : "text-muted hover:text-fg"
              }`}
            >
              <Clapperboard className="size-4" aria-hidden="true" />
              Video
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={kind === "audio"}
              onClick={() => chooseKind("audio")}
              className={`inline-flex h-11 items-center justify-center gap-2 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors ${
                kind === "audio"
                  ? "bg-surface-2 text-fg shadow-sm"
                  : "text-muted hover:text-fg"
              }`}
            >
              <AudioLines className="size-4" aria-hidden="true" />
              Audio
            </button>
          </div>

          {kind === "video" ? (
            <div className="mt-5 flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-muted">Container</span>
              <div
                className="inline-flex rounded-lg border border-line bg-bg p-1"
                role="tablist"
                aria-label="Video container"
              >
                {VIDEO_CONTAINERS.map((tab) => {
                  const active = container === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => chooseContainer(tab.id)}
                      className={`h-8 rounded-md px-3.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                        active ? "bg-surface-2 text-fg" : "text-muted hover:text-fg"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <fieldset className="mt-4">
            <legend className="text-xs font-medium text-muted">
              {kind === "audio" ? "Format" : "Quality"}
            </legend>
            <div
              className="mt-2.5 grid grid-cols-3 gap-2 sm:grid-cols-4"
              role="radiogroup"
              aria-label={kind === "audio" ? "Audio formats" : `${container.toUpperCase()} qualities`}
            >
              {visibleFormats.map((item) => {
                const active = item.id === selected.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => selectFormat(item.id)}
                    className={`flex h-13 flex-col items-start justify-center rounded-lg px-3.5 text-left transition-colors ${
                      active
                        ? "bg-fg text-bg"
                        : "bg-surface-2 text-fg hover:bg-surface-hover"
                    }`}
                  >
                    <span className="text-sm leading-none font-semibold tabular-nums whitespace-nowrap">
                      {item.label}
                    </span>
                    <span
                      className={`mt-1 text-xs leading-none tabular-nums whitespace-nowrap ${
                        active ? "opacity-75" : "text-muted"
                      }`}
                    >
                      {item.kind === "audio" ? item.detail : item.codec}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {selected.id === "mp3" ? (
            <fieldset className="mt-4">
              <legend className="text-xs font-medium text-muted">MP3 bitrate</legend>
              <div className="mt-2 grid grid-cols-4 gap-2">
                {AUDIO_BITRATES.map((rate) => {
                  const active = bitrate === rate;
                  return (
                    <button
                      key={rate}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setBitrate(rate)}
                      className={`h-10 rounded-lg text-xs font-semibold tabular-nums whitespace-nowrap transition-colors sm:text-sm ${
                        active
                          ? "bg-fg text-bg"
                          : "bg-surface-2 text-fg hover:bg-surface-hover"
                      }`}
                    >
                      {rate}k
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ) : null}

          <div className="mt-6 flex flex-col gap-2 sm:flex-row">
            <button
              type="submit"
              disabled={phase === "working"}
              className="inline-flex h-13 flex-1 items-center justify-center gap-2 rounded-xl bg-ember px-6 text-base font-semibold text-ember-fg whitespace-nowrap transition-colors hover:bg-ember-hover disabled:opacity-65"
            >
              {phase === "working" ? (
                <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="size-4" aria-hidden="true" />
              )}
              <span className="tabular-nums">
                {phase === "working"
                  ? `Preparing${elapsedSec > 0 ? ` (${elapsedSec}s)` : "…"}`
                  : actionLabel}
              </span>
            </button>
            {phase === "working" ? (
              <button
                type="button"
                onClick={handleCancel}
                className="h-13 rounded-xl border border-line px-5 text-sm font-medium text-fg whitespace-nowrap transition-colors hover:bg-surface-2"
              >
                Cancel
              </button>
            ) : null}
          </div>

          <details className="mt-5 border-t border-line pt-4">
            <summary className="flex min-h-8 items-center justify-between text-xs font-medium text-muted transition-colors hover:text-fg">
              <span className="inline-flex items-center gap-2">
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                More options
              </span>
              {extended || hasCustomKey ? (
                <span className="text-ember">Customized</span>
              ) : null}
            </summary>

            <div className="mt-4 space-y-4">
              <label className="flex cursor-pointer items-start gap-3 text-sm text-fg">
                <input
                  type="checkbox"
                  checked={extended}
                  onChange={(event) => setExtended(event.target.checked)}
                  className="mt-0.5 size-4 rounded accent-ember"
                />
                <span>
                  <span className="font-medium">Allow long videos</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-muted">
                    Requests extended duration limits when supported. 4K and 8K remain capped
                    shorter.
                  </span>
                </span>
              </label>

              <div>
                <label
                  htmlFor="custom-key"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-muted"
                >
                  <KeyRound className="size-3.5" aria-hidden="true" />
                  Custom SaveNow key (optional)
                </label>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    id="custom-key"
                    type={showKey ? "text" : "password"}
                    value={customKey}
                    onChange={(event) => setCustomKey(event.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="Uses built-in public client when empty"
                    className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-bg px-3 text-sm text-fg outline-none transition-colors focus:border-ember"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((prev) => !prev)}
                    aria-label={showKey ? "Hide key" : "Show key"}
                    className="grid size-10 shrink-0 place-items-center rounded-lg border border-line bg-bg text-muted transition-colors hover:text-fg"
                  >
                    {showKey ? (
                      <EyeOff className="size-4" aria-hidden="true" />
                    ) : (
                      <Eye className="size-4" aria-hidden="true" />
                    )}
                  </button>
                  {hasCustomKey ? (
                    <button
                      type="button"
                      onClick={() => setCustomKey("")}
                      className="h-10 shrink-0 rounded-lg border border-line px-3 text-xs font-medium text-muted whitespace-nowrap transition-colors hover:text-fg"
                    >
                      Reset
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          </details>
        </form>

        <JobStatusCard
          phase={phase}
          job={job}
          error={error}
          elapsedSec={elapsedSec}
          copied={copied}
          onCancel={handleCancel}
          onRetry={() => void executeDownload()}
          onCopyLink={(url) => void handleCopyLink(url)}
          onDismiss={handleDismiss}
        />
      </main>

      <footer className="relative px-5 py-7 text-center text-xs leading-relaxed text-muted">
        Links are temporary and served directly by the conversion host. Save only content you have
        permission to keep.
      </footer>
    </div>
  );
}
