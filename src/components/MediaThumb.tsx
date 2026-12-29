import { useEffect, useState } from "react";
import { AudioLines, Clapperboard } from "lucide-react";
import type { MediaKind } from "../lib/formats.ts";
import { isSafeHttpsUrl } from "../lib/youtube.ts";

interface MediaThumbProps {
  src: string | null | undefined;
  alt: string;
  kind?: MediaKind;
  className?: string;
}

export function MediaThumb({ src, alt, kind = "video", className = "" }: MediaThumbProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const validSrc = !failed && isSafeHttpsUrl(src) ? src : null;

  if (!validSrc) {
    return (
      <div
        className={`grid shrink-0 place-items-center bg-gradient-to-br from-surface-2 to-bg text-muted ${className}`}
        aria-hidden="true"
      >
        {kind === "audio" ? (
          <AudioLines className="size-5 opacity-70" />
        ) : (
          <Clapperboard className="size-5 opacity-70" />
        )}
      </div>
    );
  }

  return (
    <img
      src={validSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`shrink-0 bg-surface-2 object-cover ${className}`}
    />
  );
}
