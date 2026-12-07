"use client";
/**
 * The course player's look of the video player: the chapters as a strip below the video, and speed and subtitles
 * for the player's settings panel. Their own part so the player keeps the state and places them.
 */
import type { ReactNode } from "react";
import type { VideoDetail } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { formatTime, SPEEDS } from "./format";

/** The chapters as a strip of cards; the one playing is marked. */
export function StageChapters({
  video,
  nowMs,
  seek,
}: {
  video: VideoDetail;
  nowMs: number;
  seek: (ms: number) => void;
}) {
  const { t } = useI18n();
  return (
    <ol aria-label={t("learn.video.chapters")} className="flex shrink-0 gap-2.5 overflow-x-auto pb-1">
      {video.chapters.map((c) => {
        const current = nowMs >= c.startMs && nowMs < c.endMs;
        return (
          <li key={c.position} className="shrink-0">
            <button
              type="button"
              onClick={() => seek(c.startMs)}
              aria-current={current ? "true" : undefined}
              title={c.title}
              className={`flex h-14 w-44 flex-col justify-center rounded-xl border bg-white px-3 text-left text-sm shadow-[0_2px_10px_rgba(26,56,101,0.08)] transition sm:w-52 ${
                current ? "border-teal-500 ring-1 ring-teal-500" : "border-[#e1e8f3] hover:border-[#c9d5e6]"
              }`}
            >
              <span className="text-xs tabular-nums text-[#5b6b84]">{formatTime(c.startMs)}</span>
              <span className="w-full truncate font-medium">{c.title}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** Speed, subtitles on or off, and the subtitle language, for the player's settings panel. */
export function StageSettings({
  speed,
  setSpeed,
  lines,
  showSubs,
  setShowSubs,
  languages,
}: {
  speed: number;
  setSpeed: (speed: number) => void;
  lines: VideoDetail["transcript"];
  showSubs: boolean;
  setShowSubs: (show: boolean) => void;
  languages: ReactNode;
}) {
  const { t, number } = useI18n();
  return (
    <div className="space-y-6 text-sm">
      <fieldset>
        <legend className="mb-2 font-medium">{t("learn.video.speed")}</legend>
        <div className="flex flex-wrap gap-1.5">
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={speed === s}
              onClick={() => setSpeed(s)}
              className={`h-10 min-w-14 rounded-full px-3 font-medium tabular-nums transition ${speed === s ? "bg-teal-500 text-[#06211f]" : "bg-[#eef3fa] text-[#142c50] hover:bg-[#dbe5f3]"}`}
            >
              {number(s)}×
            </button>
          ))}
        </div>
      </fieldset>
      {lines.length > 0 && (
        <label className="flex items-center justify-between gap-4">
          <span className="font-medium">{t("learn.video.subtitles")}</span>
          <input
            type="checkbox"
            checked={showSubs}
            onChange={(e) => setShowSubs(e.target.checked)}
            className="size-5 accent-teal-500"
          />
        </label>
      )}
      {languages && (
        <div className="flex items-center justify-between gap-4">
          <span className="font-medium" aria-hidden>
            {t("learn.video.subtitleLanguage")}
          </span>
          {languages}
        </div>
      )}
    </div>
  );
}
