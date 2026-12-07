"use client";

import { useEffect, useRef } from "react";
import { attachHls, streamIdentity } from "@/lib/hls";
import { mediaSrc } from "./course-cover";

/** A plain HLS video with controls (library, course previews, public pages). */
export function HlsVideo({
  playbackUrl,
  posterUrl,
  label,
  className = "",
}: {
  playbackUrl: string;
  posterUrl: string | null;
  label: string;
  className?: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  // A newly signed address of the same film keeps the player as it is (see streamIdentity).
  const url = useRef(playbackUrl);
  url.current = playbackUrl;
  const identity = streamIdentity(playbackUrl);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    let destroy: (() => void) | undefined;
    let gone = false;
    void attachHls(video, mediaSrc(url.current)).then((stop) => (gone ? stop() : (destroy = stop)));
    return () => {
      gone = true;
      destroy?.();
    };
  }, [identity]);
  return (
    <video
      ref={ref}
      controls
      playsInline
      preload="metadata"
      poster={posterUrl ? mediaSrc(posterUrl) : undefined}
      aria-label={label}
      className={`w-full bg-slate-900 ${className}`}
    />
  );
}
