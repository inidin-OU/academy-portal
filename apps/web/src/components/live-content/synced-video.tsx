"use client";

/** The live stage's video that everyone watches at the same moment; it keeps the players in step. */
import { useEffect, useRef, useState } from "react";
import type { Presenting, PresentedMaterial } from "@academy/contracts";
import { attachHls, streamIdentity } from "@/lib/hls";
import { useI18n } from "@/lib/i18n";
import { mediaSrc } from "../course-cover";

/**
 * A video everyone watches at the same moment. The presenter's player has the controls and
 * reports play, pause and jumps; the others follow (and catch up if they drift).
 */
export function SyncedVideo({
  material,
  state,
  mine,
  onControl,
}: {
  material: Extract<PresentedMaterial, { kind: "video" }>;
  state: Extract<Presenting, { kind: "video" }>;
  mine: boolean;
  onControl: (playing: boolean, positionMs: number) => void;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLVideoElement>(null);
  const [blocked, setBlocked] = useState(false);
  const stream = streamIdentity(material.playbackUrl);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    let stop: (() => void) | undefined;
    let gone = false;
    void attachHls(video, mediaSrc(material.playbackUrl)).then((s) => (gone ? s() : (stop = s)));
    return () => {
      gone = true;
      stop?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- A newly signed address of the same film keeps the player as it is (see streamIdentity); only another film reattaches.
  }, [stream]);

  // The presenter: every play, pause and jump goes to everyone.
  useEffect(() => {
    const video = ref.current;
    if (!video || !mine) return;
    const report = () => onControl(!video.paused, Math.round(video.currentTime * 1000));
    const events = ["play", "pause", "seeked"] as const;
    for (const e of events) video.addEventListener(e, report);
    return () => {
      for (const e of events) video.removeEventListener(e, report);
    };
  }, [mine, onControl]);

  // Everyone else: be where the presenter is.
  useEffect(() => {
    const video = ref.current;
    if (!video || mine) return;
    const follow = () => {
      const target = state.positionMs + (state.playing ? Date.now() - Date.parse(state.syncedAt) : 0);
      if (Math.abs(video.currentTime * 1000 - target) > 1500) video.currentTime = target / 1000;
      if (state.playing && video.paused)
        video.play().then(
          () => setBlocked(false),
          () => setBlocked(true),
        );
      if (!state.playing && !video.paused) video.pause();
    };
    follow();
    const timer = setInterval(follow, 5000);
    return () => clearInterval(timer);
  }, [mine, state.playing, state.positionMs, state.syncedAt]);

  return (
    <div className="relative size-full">
      <video
        ref={ref}
        controls={mine}
        playsInline
        poster={material.posterUrl ? mediaSrc(material.posterUrl) : undefined}
        data-stage="content"
        data-name={state.title}
        aria-label={state.title}
        className="size-full bg-black object-contain"
      />
      {blocked && (
        <button
          type="button"
          onClick={() =>
            ref.current?.play().then(
              () => setBlocked(false),
              () => {},
            )
          }
          className="absolute inset-0 m-auto h-fit w-fit rounded-lg bg-white px-4 py-2 text-sm font-medium text-slate-900 shadow"
        >
          ▶ {t("live.content.play")}
        </button>
      )}
    </div>
  );
}
