"use client";

/** The tabs, windows and screens picked for the next recording, with a button to add one more. */

import { Button } from "@/components/ui";
import { surfaceOf } from "@/lib/studio-recorder";
import { SMALL, type PanelProps } from "./common";

/** The picked sources; each can be removed again. */
export function SourceList({ state, actions, t }: PanelProps) {
  const { sources } = state;
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold text-slate-300">{t("studio.recorder.sources.title")}</p>
      {sources.length > 0 && (
        <ul className="space-y-1">
          {sources.map((x, i) => {
            const { kind, label } = surfaceOf(x);
            return (
              <li key={i} className="flex items-center gap-2 rounded-md bg-slate-800 px-2 py-1 text-xs">
                <span className="shrink-0 font-medium text-teal-300">
                  {t(`studio.recorder.sources.kinds.${kind ?? "other"}`)}
                </span>
                <span className="min-w-0 flex-1 truncate text-slate-300">{label}</span>
                <button
                  type="button"
                  className="shrink-0 rounded px-1 hover:bg-slate-700"
                  aria-label={t("studio.recorder.sources.remove")}
                  onClick={() => actions.removeSource(x)}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <Button variant="secondary" className={`${SMALL} w-full`} onClick={() => void actions.addSource()}>
        {sources.length ? t("studio.recorder.sources.addMore") : t("studio.recorder.sources.add")}
      </Button>
      <p className="text-xs text-slate-400">{t("studio.recorder.sources.hint")}</p>
    </div>
  );
}
