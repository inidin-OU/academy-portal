"use client";
/**
 * The classic look's controls of the video player, below the video: AI badge, speed, subtitles, time, and the
 * chapters. Their own part so the player keeps the state.
 */
import type { ReactNode } from "react";
import type { VideoDetail } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { AiBadge } from "../ai-badge";
import { formatTime, SPEEDS } from "./format";

/** The controls row and the chapter buttons below the video. */
export function ClassicControls({
  video,
  speed,
  setSpeed,
  lines,
  showSubs,
  setShowSubs,
  languages,
  nowMs,
  durationMs,
  fill,
  seek,
}: {
  video: VideoDetail;
  speed: number;
  setSpeed: (speed: number) => void;
  lines: VideoDetail["transcript"];
  showSubs: boolean;
  setShowSubs: (show: boolean) => void;
  languages: ReactNode;
  nowMs: number;
  durationMs: number;
  fill: boolean;
  seek: (ms: number) => void;
}) {
  const { t, number } = useI18n();
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <AiBadge provider={video.aiProvider} />
        <label className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
          {t("learn.video.speed")}
          <select
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
            className="rounded-md border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900"
          >
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {number(s)}×
              </option>
            ))}
          </select>
        </label>
        {lines.length > 0 && (
          <label className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
            <input type="checkbox" checked={showSubs} onChange={(e) => setShowSubs(e.target.checked)} />
            {t("learn.video.subtitles")}
          </label>
        )}
        {languages}
        <span className="text-slate-500">
          {formatTime(nowMs)} / {formatTime(durationMs)}
        </span>
      </div>
      {video.chapters.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-semibold">{t("learn.video.chapters")}</h3>
          <ol className={`flex gap-2 ${fill ? "overflow-x-auto pb-1" : "flex-wrap"}`}>
            {video.chapters.map((c) => {
              const current = nowMs >= c.startMs && nowMs < c.endMs;
              return (
                <li key={c.position}>
                  <button
                    onClick={() => seek(c.startMs)}
                    className={`shrink-0 rounded-lg border px-3 py-1.5 text-left text-sm ${
                      current
                        ? "border-brand-500 bg-brand-50 dark:bg-brand-700/20"
                        : "border-slate-200 hover:border-slate-300 dark:border-slate-700"
                    }`}
                  >
                    <span className="mr-2 text-slate-500">{formatTime(c.startMs)}</span>
                    {c.title}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </>
  );
}
