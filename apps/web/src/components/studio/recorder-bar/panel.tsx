"use client";

/** The recorder's panel: header, the part for the current phase, and the error line. */

import { Button } from "@/components/ui";
import { canRecord } from "@/lib/studio-recorder";
import { ChoosePanel } from "./choose-panel";
import { SMALL, type PanelProps } from "./common";
import { CompactBar, RecordingPanel } from "./recording-panel";
import { ReviewPanel } from "./review-panel";

/** The whole panel, drawn into the controls window or the side panel. */
export function RecorderPanel(props: PanelProps) {
  const { state, view, actions, t } = props;
  const { phase, mic, mode, host, result, error } = state;
  return (
    <div
      role="region"
      aria-label={t("studio.recorder.title")}
      className="@container flex h-full min-h-dvh flex-col gap-3 overflow-y-auto bg-slate-900 p-4 text-sm text-slate-100"
    >
      <div className={`flex items-center justify-between gap-2 ${view.compact ? "hidden" : ""}`}>
        <span className="font-semibold text-teal-300">{t("studio.recorder.title")}</span>
        <Button variant="ghost" className={`${SMALL} !text-slate-200 hover:bg-slate-800`} onClick={actions.close}>
          {t("studio.recorder.close")}
        </Button>
      </div>

      {!canRecord() && <p className="text-xs text-slate-300">{t("studio.recorder.unsupported")}</p>}

      {canRecord() && phase === "choose" && <ChoosePanel {...props} />}

      {phase === "preparing" && (
        <div className="space-y-2" role="status">
          <p className="text-sm">{t("studio.recorder.preparing")}</p>
          {(mic || mode !== "screen") && (
            <p className="text-xs text-amber-200">
              {host ? t("studio.recorder.permissionHint") : t("studio.recorder.permissionHintTab")}
            </p>
          )}
        </div>
      )}

      {view.compact && <CompactBar {...props} />}

      {!view.compact && (phase === "countdown" || phase === "recording") && <RecordingPanel {...props} />}

      {phase === "review" && result && <ReviewPanel {...props} result={result} />}

      {error && (
        <p role="alert" className="text-xs text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}
