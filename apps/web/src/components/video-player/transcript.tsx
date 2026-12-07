"use client";
/**
 * The click-to-seek transcript of the video player, with the line being spoken highlighted. Its own part so the
 * player keeps the state; the player decides where it shows (beside the video, a side panel, or not at all).
 */
import type { RefObject } from "react";
import type { VideoDetail } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { formatTime } from "./format";

/** The transcript list; `transcriptRef` is the list the player scrolls to keep the active line in view. */
export function VideoTranscript({
  stage,
  transcriptTarget,
  fill,
  lines,
  activeIdx,
  transcriptRef,
  seek,
}: {
  stage: boolean;
  transcriptTarget?: HTMLElement | null;
  fill: boolean;
  lines: VideoDetail["transcript"];
  activeIdx: number;
  transcriptRef: RefObject<HTMLOListElement | null>;
  seek: (ms: number) => void;
}) {
  const { t } = useI18n();
  return (
    <aside
      className={
        stage
          ? "flex h-full min-h-0 flex-col"
          : `flex flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 ${transcriptTarget || fill ? "h-full min-h-0" : "max-h-[32rem]"}`
      }
    >
      {!stage && (
        <h3 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold dark:border-slate-800">
          {t("learn.video.transcript")}
        </h3>
      )}
      {lines.length === 0 ? (
        <p className={`p-4 text-sm ${stage ? "text-[#5b6b84]" : "text-slate-500"}`}>{t("learn.video.noTranscript")}</p>
      ) : (
        <ol ref={transcriptRef} className="relative min-h-0 flex-1 overflow-y-auto p-2">
          {lines.map((s, i) => (
            <li key={s.startMs}>
              <button
                onClick={() => seek(s.startMs)}
                className={`flex w-full gap-3 rounded-md px-2 py-1.5 text-left text-sm ${
                  stage
                    ? i === activeIdx
                      ? "bg-teal-50 text-[#142c50]"
                      : "text-[#3d4f6b] hover:bg-[#eef3fa]"
                    : i === activeIdx
                      ? "bg-brand-50 text-slate-900 dark:bg-brand-700/20 dark:text-white"
                      : "text-slate-600 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800"
                }`}
              >
                <span
                  className={`shrink-0 tabular-nums text-xs leading-5 ${stage ? "text-[#5b6b84]" : "text-slate-400"}`}
                >
                  {formatTime(s.startMs)}
                </span>
                <span>{s.text}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}
