"use client";

/** The controls while counting down and recording: the small pill for whole-screen recordings and the full panel. */

import { Button } from "@/components/ui";
import { formatTime } from "@/components/video-player";
import { SMALL, type PanelProps } from "./common";
import { MarksToolbar } from "./marks-toolbar";

/** While a whole screen is recorded: time, stop, pause and a way to open the full controls. */
export function CompactBar({ view, actions, t }: PanelProps) {
  const { paused } = view;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="inline-flex items-center gap-2 tabular-nums" role="status">
        <span className={`size-2.5 rounded-full ${paused ? "bg-amber-400" : "animate-pulse bg-red-500"}`} aria-hidden />
        {formatTime(view.elapsed)}
      </span>
      <Button className={`${SMALL} bg-red-600 hover:bg-red-700`} onClick={() => void actions.stop()}>
        {t("studio.recorder.stop")}
      </Button>
      <Button variant="ghost" className={`${SMALL} !text-slate-100 hover:bg-slate-800`} onClick={actions.togglePause}>
        {paused ? t("studio.recorder.resume") : t("studio.recorder.pause")}
      </Button>
      <Button variant="ghost" className={`${SMALL} !text-slate-100 hover:bg-slate-800`} onClick={actions.expand}>
        {t("studio.recorder.more")}
      </Button>
    </div>
  );
}

/** The countdown or the running recording: status, level meter, buttons, and the mark tools beside them. */
export function RecordingPanel(props: PanelProps) {
  const { state, view, actions, t, live } = props;
  const { mode, phase, count, wholeScreen, level } = state;
  const { paused, marking } = view;
  return (
    <div className={`grid gap-4 ${mode === "camera" || marking ? "@2xl:grid-cols-2" : ""}`}>
      {mode === "camera" && (
        <video ref={live} autoPlay muted playsInline className="aspect-video w-full rounded-lg bg-black" />
      )}
      <div className="min-w-0 space-y-3">
        {wholeScreen && <p className="text-xs text-amber-200">{t("studio.recorder.wholeScreenHint")}</p>}
        <div className="flex items-center gap-2 tabular-nums" role="status">
          <span
            className={`size-2.5 rounded-full ${phase !== "recording" ? "bg-slate-500" : paused ? "bg-amber-400" : "animate-pulse bg-red-500"}`}
            aria-hidden
          />
          {phase === "countdown"
            ? t("studio.recorder.countdown", { count })
            : `${paused ? t("studio.recorder.paused") : t("studio.recorder.recording")} · ${formatTime(view.elapsed)}`}
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-700" aria-hidden>
          <div
            className="h-full rounded-full bg-teal-400 transition-[width] duration-100"
            style={{ width: `${Math.round(level * 100)}%` }}
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {phase === "countdown" && (
            <Button variant="ghost" className="!text-slate-100 hover:bg-slate-800" onClick={actions.reset}>
              {t("studio.recorder.discard")}
            </Button>
          )}
          {phase === "recording" && (
            <>
              <Button className="bg-red-600 hover:bg-red-700" onClick={() => void actions.stop()}>
                {t("studio.recorder.stop")}
              </Button>
              <Button variant="ghost" className="!text-slate-100 hover:bg-slate-800" onClick={actions.togglePause}>
                {paused ? t("studio.recorder.resume") : t("studio.recorder.pause")}
              </Button>
            </>
          )}
        </div>
      </div>
      {marking && <MarksToolbar {...props} />}
    </div>
  );
}
