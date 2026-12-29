import { Check, CircleAlert, Copy, Download, LoaderCircle, RotateCcw, X } from "lucide-react";
import type { MediaKind } from "../lib/formats.ts";
import { isSafeHttpsUrl } from "../lib/youtube.ts";
import { MediaThumb } from "./MediaThumb.tsx";

export type JobPhase = "idle" | "working" | "ready" | "error";

export interface JobView {
  title: string | null;
  thumbnail: string | null;
  formatLabel: string | null;
  kind: MediaKind;
  text: string | null;
  progress: number;
  downloadUrl: string | null;
}

interface JobStatusCardProps {
  phase: JobPhase;
  job: JobView;
  error: string | null;
  elapsedSec: number;
  copied: boolean;
  onCancel: () => void;
  onRetry: () => void;
  onCopyLink: (url: string) => void;
  onDismiss: () => void;
}

function progressPercent(progress: number, ready: boolean): number {
  if (ready) return 100;
  if (!Number.isFinite(progress) || progress <= 0) return 6;
  if (progress >= 1000) return 100;
  if (progress > 100) return Math.max(6, Math.min(96, Math.round(progress / 10)));
  return Math.max(6, Math.min(96, Math.round(progress)));
}

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return mins > 0 ? `${mins}:${String(secs).padStart(2, "0")}` : `${secs}s`;
}

export function JobStatusCard({
  phase,
  job,
  error,
  elapsedSec,
  copied,
  onCancel,
  onRetry,
  onCopyLink,
  onDismiss,
}: JobStatusCardProps) {
  if (phase === "idle") return null;

  const pct = progressPercent(job.progress, phase === "ready");
  const safeDownload = isSafeHttpsUrl(job.downloadUrl) ? job.downloadUrl : null;

  return (
    <section
      className="mt-5 rounded-xl border border-line bg-surface p-5"
      aria-live="polite"
      aria-atomic="false"
    >
      <div className="flex items-start gap-4">
        <MediaThumb
          src={job.thumbnail}
          alt={job.title ? `Thumbnail for ${job.title}` : "Video thumbnail"}
          kind={job.kind}
          className="h-16 w-28 rounded-lg"
        />

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2 text-xs text-muted">
            <span className="truncate">{job.formatLabel || "Selected format"}</span>
            <div className="flex shrink-0 items-center gap-2 tabular-nums">
              {phase === "working" ? (
                <>
                  <span>{formatElapsed(elapsedSec)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{pct}%</span>
                </>
              ) : phase === "ready" ? (
                <span className="font-medium text-ok">Ready</span>
              ) : (
                <span className="font-medium text-ember">Failed</span>
              )}
              {phase !== "working" ? (
                <button
                  type="button"
                  onClick={onDismiss}
                  aria-label="Dismiss conversion card"
                  className="-mr-1 grid size-7 place-items-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-fg"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>

          <h2 className="mt-1 truncate font-display text-xl leading-snug text-fg">
            {job.title || (phase === "error" ? "Conversion did not finish" : "Preparing file")}
          </h2>

          <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted">
            {phase === "working" ? (
              <LoaderCircle className="size-3.5 shrink-0 animate-spin text-ember" aria-hidden="true" />
            ) : null}
            <span className="truncate">{job.text || (phase === "ready" ? "Ready to save" : "Working")}</span>
          </p>
        </div>
      </div>

      <div
        className="mt-4 h-1.5 overflow-hidden rounded-full bg-surface-2"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Conversion progress"
      >
        <div
          className={`h-full rounded-full transition-transform duration-300 ease-out origin-left ${
            phase === "ready" ? "bg-ok" : "bg-ember"
          }`}
          style={{ transform: `scaleX(${pct / 100})` }}
        />
      </div>

      {phase === "working" ? (
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex h-10 items-center justify-center rounded-lg border border-line px-4 text-sm font-medium text-fg whitespace-nowrap shrink-0 transition-colors hover:bg-surface-2"
          >
            Cancel
          </button>
        </div>
      ) : null}

      {phase === "ready" && safeDownload ? (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <a
            href={safeDownload}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-ember px-5 text-sm font-semibold text-ember-fg whitespace-nowrap shrink-0 transition-colors hover:bg-ember-hover"
          >
            <Download className="size-4" aria-hidden="true" />
            Save file
          </a>
          <button
            type="button"
            onClick={() => onCopyLink(safeDownload)}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-line px-5 text-sm font-medium text-fg whitespace-nowrap shrink-0 transition-colors hover:bg-surface-2"
          >
            {copied ? (
              <Check className="size-4 text-ok" aria-hidden="true" />
            ) : (
              <Copy className="size-4" aria-hidden="true" />
            )}
            {copied ? "Link copied" : "Copy link"}
          </button>
        </div>
      ) : null}

      {phase === "error" && error ? (
        <div className="mt-4 flex flex-col gap-3 rounded-lg border border-ember/30 bg-ember/10 p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-start gap-2.5 text-sm leading-relaxed text-fg">
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-ember" aria-hidden="true" />
            <span>{error}</span>
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-ember px-4 text-sm font-semibold text-ember-fg whitespace-nowrap transition-colors hover:bg-ember-hover"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : null}
    </section>
  );
}
