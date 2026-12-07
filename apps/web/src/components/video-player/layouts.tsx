// The video player's two looks once the film is ready (the room's stage, and the classic box with its controls and
// transcript beside), what shows before that, and the small pure choices they share.
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import type { VideoDetail } from "@academy/contracts";
import { apiUrl } from "@/lib/api";
import type { I18n } from "@/lib/i18n";
import { AiBadge } from "../ai-badge";
import { ClassicControls } from "./classic";
import { StageChapters, StageSettings } from "./stage";

/** The lines of the transcript or of the chosen subtitle track (the original transcript when it has none). */
export const linesOf = (video: VideoDetail | null, subLang: string) =>
  video ? (video.captionTracks.find((c) => c.language === subLang)?.segments ?? video.transcript) : [];

/** The subtitle shown now: the active line while it lasts, when subtitles are on; else null. */
export const subtitleOf = (lines: VideoDetail["transcript"], activeIdx: number, nowMs: number, showSubs: boolean) =>
  showSubs && activeIdx >= 0 && nowMs < lines[activeIdx]!.endMs ? lines[activeIdx]!.text : null;

/** The player's box: on the stage, filling its place, or 16:9. */
const boxOf = (stage: boolean, fill: boolean) =>
  stage ? "h-full rounded-2xl" : fill ? "h-full rounded-xl" : "aspect-video rounded-xl";

/** Before the film can play: a placeholder while it loads, then that it failed or is still being processed. */
export function waitingElement(
  t: I18n["t"],
  video: VideoDetail | null,
  { stage, fill }: { stage: boolean; fill: boolean },
) {
  const box = boxOf(stage, fill);
  if (!video)
    return <div className={`${box} animate-pulse ${stage ? "bg-[#1a3865]" : "bg-slate-200 dark:bg-slate-800"}`} />;
  return (
    <div
      className={`flex ${box} items-center justify-center p-4 text-center text-sm ${stage ? "bg-[#1a3865] text-white" : "bg-slate-100 text-slate-500 dark:bg-slate-900"}`}
    >
      {video.status === "failed" ? t("learn.video.failed") : t("learn.video.processing")}
    </div>
  );
}

/** The poster: the film's picture, else an audio lesson's waveform. */
export const posterOf = (video: VideoDetail) =>
  video.thumbnailUrl ? apiUrl(video.thumbnailUrl) : video.waveformUrl ? apiUrl(video.waveformUrl) : undefined;

/** Where the transcript goes: none, into the given target, none on the stage, else beside the video. */
export interface TranscriptPlace {
  showTranscript: boolean;
  transcriptTarget: HTMLElement | null | undefined;
  stage: boolean;
}

/** The transcript as placed: nothing, a portal into its target, or the element itself. */
export const placeTranscript = (transcript: ReactNode, { showTranscript, transcriptTarget, stage }: TranscriptPlace) =>
  !showTranscript ? null : transcriptTarget ? createPortal(transcript, transcriptTarget) : stage ? null : transcript;

/** What both looks show: the film and its parts, the time, the speed and the subtitles. */
export interface Look {
  video: VideoDetail;
  audio: boolean;
  picture: ReactNode;
  transcriptOut: ReactNode;
  languages: ReactNode;
  nowMs: number;
  seek: (ms: number) => void;
  speed: number;
  setSpeed: (speed: number) => void;
  lines: VideoDetail["transcript"];
  showSubs: boolean;
  setShowSubs: (on: boolean) => void;
}

/** The room's stage look: the film with its AI mark, the chapters below, settings in the settings panel. */
export function stageElement(look: Look, settingsTarget: HTMLElement | null | undefined) {
  const { video, audio, picture, transcriptOut, languages, nowMs, seek, speed, setSpeed, lines, showSubs } = look;
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className={`relative overflow-hidden rounded-2xl bg-[#1a3865] ${audio ? "shrink-0" : "min-h-0 flex-1"}`}>
        {picture}
        {video.aiProvider && (
          <span className="absolute top-3 left-3">
            <AiBadge provider={video.aiProvider} />
          </span>
        )}
      </div>
      {video.chapters.length > 0 && <StageChapters video={video} nowMs={nowMs} seek={seek} />}
      {transcriptOut}
      {settingsTarget &&
        createPortal(
          <StageSettings
            speed={speed}
            setSpeed={setSpeed}
            lines={lines}
            showSubs={showSubs}
            setShowSubs={look.setShowSubs}
            languages={languages}
          />,
          settingsTarget,
        )}
    </div>
  );
}

/** How the classic look sits: beside its transcript or alone, filling its place or not. */
export interface ClassicPlace {
  transcriptTarget: HTMLElement | null | undefined;
  showTranscript: boolean;
  fill: boolean;
}

/** The classic look: the film with its controls, and the transcript beside it on wide screens. */
export function classicElement(look: Look, { transcriptTarget, showTranscript, fill }: ClassicPlace) {
  const { video, audio, picture, transcriptOut, languages, nowMs, seek, speed, setSpeed, lines, showSubs } = look;
  const durationMs = video.durationMs ?? 0;
  return (
    <div
      className={
        transcriptTarget || !showTranscript
          ? "h-full min-h-0"
          : `grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px] ${fill ? "h-full min-h-0" : ""}`
      }
    >
      <div className={fill ? "flex h-full min-h-0 flex-col gap-3" : "min-w-0 space-y-3"}>
        <div
          className={`relative overflow-hidden rounded-xl ${audio ? "bg-[#1a3865]" : "bg-black"} ${fill && !audio ? "min-h-0 flex-1" : ""}`}
        >
          {picture}
        </div>
        <ClassicControls
          video={video}
          speed={speed}
          setSpeed={setSpeed}
          lines={lines}
          showSubs={showSubs}
          setShowSubs={look.setShowSubs}
          languages={languages}
          nowMs={nowMs}
          durationMs={durationMs}
          fill={fill}
          seek={seek}
        />
      </div>
      {transcriptOut}
    </div>
  );
}
