"use client";

import { useEffect, useRef, useState } from "react";
import type { LiveRecording } from "@academy/contracts";
import { api } from "@/lib/api";
import { attachHls } from "@/lib/hls";
import { useI18n } from "@/lib/i18n";
import { mediaSrc } from "./course-cover";

const POLL_PROCESSING_MS = 10_000;

/** A session's recording to watch; while it is being processed, says so (and checks again). */
export function RecordingPlayer({ token, sessionId, title }: { token: string; sessionId: string; title: string }) {
  const { t } = useI18n();
  const [recording, setRecording] = useState<LiveRecording | null>(null);
  const [missing, setMissing] = useState(false);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      api.liveRecording(token, sessionId).then(
        (r) => {
          if (gone) return;
          setRecording(r.recording);
          if (r.recording.status === "processing") timer = setTimeout(load, POLL_PROCESSING_MS);
        },
        () => !gone && setMissing(true),
      );
    void load();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [token, sessionId]);

  const url = recording?.playbackUrl ?? null;
  useEffect(() => {
    const el = video.current;
    if (!el || !url) return;
    let stop: (() => void) | undefined;
    let gone = false;
    void attachHls(el, mediaSrc(url)).then((s) => (gone ? s() : (stop = s)));
    return () => {
      gone = true;
      stop?.();
    };
  }, [url]);

  if (missing) return <p className="text-sm text-slate-500">{t("live.summary.noRecording")}</p>;
  if (!recording) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  if (recording.status === "processing")
    return <p className="text-sm text-slate-500">{t("live.summary.processing")}</p>;
  if (recording.status === "failed") return <p className="text-sm text-slate-500">{t("live.summary.failed")}</p>;
  return (
    <video
      ref={video}
      controls
      playsInline
      poster={recording.posterUrl ? mediaSrc(recording.posterUrl) : undefined}
      aria-label={t("live.summary.recordingOf", { title })}
      className="aspect-video w-full rounded-xl bg-black"
    />
  );
}
