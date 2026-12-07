"use client";

/** The mark tools beside a screen recording: tool, colour, undo and clear, fading. */

import { markColors, markTools } from "@/lib/studio-recorder";
import type { PanelProps } from "./common";

/** Picks how the next mark is drawn over the page; the shortcuts are in each tool's title. */
export function MarksToolbar({ state, actions, t }: PanelProps) {
  const { armed, color, marks, fade } = state;
  return (
    <div
      className="min-w-0 space-y-2 border-t border-slate-700 pt-3 @2xl:border-t-0 @2xl:border-l @2xl:pt-0 @2xl:pl-4"
      role="toolbar"
      aria-label={t("studio.recorder.marks.title")}
    >
      <p className="text-xs font-semibold text-slate-300">{t("studio.recorder.marks.title")}</p>
      <div className="grid grid-cols-4 gap-1">
        {markTools.map((tool, i) => (
          <button
            key={tool}
            type="button"
            aria-pressed={armed === tool}
            title={`${t(`studio.recorder.marks.tools.${tool}`)} (Alt+${i + 1})`}
            onClick={() => actions.arm(armed === tool ? null : tool)}
            className={`rounded-md px-1 py-1.5 text-xs font-medium ${armed === tool ? "bg-teal-500 text-slate-950" : "bg-slate-800 hover:bg-slate-700"}`}
          >
            {t(`studio.recorder.marks.tools.${tool}`)}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        {markColors.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={c}
            aria-pressed={color === c}
            onClick={() => actions.setColor(c)}
            className={`size-6 rounded-full ${color === c ? "ring-2 ring-white ring-offset-2 ring-offset-slate-900" : ""}`}
            style={{ background: c }}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          className="rounded-md bg-slate-800 px-2 py-1 text-xs hover:bg-slate-700 disabled:opacity-40"
          onClick={actions.undoMark}
          disabled={!marks.length}
        >
          {t("studio.recorder.marks.undo")}
        </button>
        <button
          type="button"
          className="rounded-md bg-slate-800 px-2 py-1 text-xs hover:bg-slate-700 disabled:opacity-40"
          onClick={actions.clearMarks}
          disabled={!marks.length}
        >
          {t("studio.recorder.marks.clear")}
        </button>
      </div>
      <label className="flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          className="size-4 accent-teal-500"
          checked={fade}
          onChange={(e) => actions.setFade(e.target.checked)}
        />
        {t("studio.recorder.marks.fade")}
      </label>
      <p className="text-xs text-slate-400">{t("studio.recorder.marks.hint")}</p>
    </div>
  );
}
