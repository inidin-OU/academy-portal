"use client";

/** Choosing what to record: the mode, the camera preview and background, the sources, the microphone. */

import { RememberOnDevice } from "@/components/remember-on-device";
import { Button } from "@/components/ui";
import { canRecordScreen, recordingModes } from "@/lib/studio-recorder";
import { CameraBackgroundPicker } from "../camera-background-picker";
import { CameraPreview } from "./camera-preview";
import type { PanelProps } from "./common";
import { SourceList } from "./source-list";

/** The panel while choosing: two columns side by side where the window is wide enough. */
export function ChoosePanel(props: PanelProps) {
  const { state, view, actions, t } = props;
  const { mode, host, saved } = state;
  const { cameraMode, screenMode } = view;
  const screenOk = canRecordScreen();
  return (
    <div className="grid gap-4 @2xl:grid-cols-2">
      <div className="min-w-0 space-y-3">
        <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label={t("studio.recorder.prepare")}>
          {recordingModes.map((m) => {
            const disabled = (m === "screen" || m === "screenCamera") && !screenOk;
            return (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                disabled={disabled}
                title={t(`studio.recorder.modeHints.${m}`)}
                onClick={() => actions.setMode(m)}
                className={`rounded-md px-2 py-1.5 text-xs font-medium disabled:opacity-40 ${mode === m ? "bg-teal-500 text-slate-950" : "bg-slate-800 hover:bg-slate-700"}`}
              >
                {t(`studio.recorder.modes.${m}`)}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-slate-400">{t(`studio.recorder.modeHints.${mode}`)}</p>
        {cameraMode && <CameraPreview {...props} />}
        {mode === "screen" && screenOk && <SourceList {...props} />}
      </div>
      <div className="min-w-0 space-y-3">
        {cameraMode && (
          <>
            <CameraBackgroundPicker
              value={state.background}
              customImage={state.customImage}
              onChange={actions.chooseBackground}
              onPickImage={(f) => void actions.pickBackgroundImage(f)}
            />
            <RememberOnDevice group="media" className="text-xs text-slate-400" />
          </>
        )}
        {mode === "screenCamera" && screenOk && <SourceList {...props} />}
        {mode !== "audio" && (
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              className="size-4 accent-teal-500"
              checked={state.mic}
              onChange={(e) => actions.setMic(e.target.checked)}
            />
            {t("studio.recorder.mic")}
          </label>
        )}
        <Button className="w-full bg-red-600 hover:bg-red-700" onClick={() => void actions.recordNow()}>
          {t("studio.recorder.recordNow")}
        </Button>
        {saved && (
          <p role="status" className="text-xs text-teal-300">
            {t("studio.recorder.saved")}
          </p>
        )}
        {!screenOk && <p className="text-xs text-amber-200">{t("studio.recorder.noScreen")}</p>}
        {screenOk && screenMode && (
          <p className="text-xs text-slate-400">
            {host ? t("studio.recorder.windowHint") : t("studio.recorder.shareHint")}
          </p>
        )}
      </div>
    </div>
  );
}
