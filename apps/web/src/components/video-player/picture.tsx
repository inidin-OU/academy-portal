"use client";
/**
 * The picture of the video player: the <video> (or <audio> with its waveform for audio lessons), the subtitle line,
 * and the knowledge check that covers the picture until it is answered. Its own part so the player keeps the state.
 */
import type { RefObject } from "react";
import type { PublicCheckpoint } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { QuestionFields, type Feedback } from "../question";
import { Button } from "../ui";

/** The media element and what lies over it; `mediaRef` is the player's handle on the element. */
export function VideoPicture({
  audio,
  poster,
  mediaRef,
  active,
  onTimeUpdate,
  save,
  fill,
  stage,
  subtitle,
  selection,
  setSelection,
  feedback,
  continueAfterCheckpoint,
  submitCheckpoint,
}: {
  audio: boolean;
  poster: string | undefined;
  mediaRef: RefObject<HTMLMediaElement | null>;
  active: PublicCheckpoint | null;
  onTimeUpdate: () => void;
  save: (ms: number, completed?: boolean) => Promise<void>;
  fill: boolean;
  stage: boolean;
  subtitle: string | null;
  selection: string[];
  setSelection: (selection: string[]) => void;
  feedback: Feedback | undefined;
  continueAfterCheckpoint: () => void;
  submitCheckpoint: () => Promise<void>;
}) {
  const { t } = useI18n();
  return (
    <>
      {audio ? (
        // An audio lesson: its waveform and the controls, not a screen-filling black box.
        <div className="flex w-full flex-col justify-center gap-3 p-4">
          {poster && <img src={poster} alt="" className="h-28 w-full rounded-lg object-cover opacity-90 sm:h-40" />}
          <audio
            ref={mediaRef as RefObject<HTMLAudioElement>}
            controls={!active}
            onTimeUpdate={onTimeUpdate}
            onPause={() => void save((mediaRef.current?.currentTime ?? 0) * 1000)}
            className="w-full"
          />
        </div>
      ) : (
        <video
          ref={mediaRef as RefObject<HTMLVideoElement>}
          controls={!active}
          playsInline
          poster={poster}
          onTimeUpdate={onTimeUpdate}
          onPause={() => void save((mediaRef.current?.currentTime ?? 0) * 1000)}
          className={fill || stage ? "h-full w-full object-contain" : "aspect-video w-full"}
        />
      )}
      {subtitle && !active && (
        <div className="pointer-events-none absolute inset-x-0 bottom-14 flex justify-center px-4">
          <span className="max-w-3xl rounded bg-black/75 px-2 py-1 text-center text-sm text-white sm:text-lg">
            {subtitle}
          </span>
        </div>
      )}
      {active && (
        <div
          className={`absolute inset-0 flex items-center justify-center p-4 ${stage ? "bg-[#142c50]/80" : "bg-slate-950/80"}`}
        >
          <div
            className={`max-h-full w-full max-w-lg overflow-auto bg-white p-5 shadow-xl ${stage ? "rounded-2xl text-[#142c50]" : "rounded-xl dark:bg-slate-900"}`}
          >
            <p className="mb-3 text-xs font-medium uppercase tracking-wide text-brand-600">{t("learn.video.check")}</p>
            <QuestionFields
              question={active.question}
              selected={selection}
              onChange={setSelection}
              feedback={feedback}
            />
            <div className="mt-4 flex justify-end">
              {feedback ? (
                <Button onClick={continueAfterCheckpoint}>{t("learn.video.continue")}</Button>
              ) : (
                <Button onClick={submitCheckpoint} disabled={selection.length === 0}>
                  {t("learn.video.checkAnswer")}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
