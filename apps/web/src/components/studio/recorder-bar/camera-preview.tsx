"use client";

/** The camera preview while choosing, with what it says while it is off, asking, starting or blocked. */

import { Button } from "@/components/ui";
import { SMALL, type PanelProps } from "./common";

/** What stands in the preview's place while there is no picture. */
function PreviewStatus({ state, actions, t }: PanelProps) {
  const { previewOn, cameraAccess, starting, slowStart } = state;
  if (!previewOn) return <p>{t("studio.recorder.preview.isOff")}</p>;
  if (cameraAccess === "denied") return <p className="text-amber-200">{t("studio.recorder.preview.blocked")}</p>;
  if (starting)
    return (
      <>
        <p>{t("studio.recorder.preview.starting")}</p>
        {slowStart && <p className="text-amber-200">{t("studio.recorder.preview.waiting")}</p>}
      </>
    );
  if (cameraAccess === "prompt")
    return (
      <>
        <p>{t("studio.recorder.preview.ask")}</p>
        <Button className={SMALL} onClick={() => void actions.showPreview()}>
          {t("studio.recorder.preview.turnOn")}
        </Button>
      </>
    );
  return <p>{t("studio.recorder.preview.starting")}</p>;
}

/** The preview with its on/off switch, in the shape the camera will have in the recording. */
export function CameraPreview(props: PanelProps) {
  const { state, actions, t, previewVideo } = props;
  const { mode, preview, previewOn } = state;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-300">{t("studio.recorder.preview.title")}</p>
        <button
          type="button"
          className="text-xs font-medium text-teal-300 hover:underline"
          onClick={actions.togglePreview}
        >
          {previewOn ? t("studio.recorder.preview.off") : t("studio.recorder.preview.on")}
        </button>
      </div>
      {/* The shape it will have: the whole picture, or the circle in the corner of a screen recording. */}
      <div
        className={
          mode === "screenCamera" && preview
            ? "relative mx-auto aspect-square w-40 overflow-hidden rounded-full border-4 border-white bg-black"
            : "relative aspect-video w-full overflow-hidden rounded-lg bg-black"
        }
      >
        <video
          ref={previewVideo}
          autoPlay
          muted
          playsInline
          className={`size-full object-cover ${preview ? "" : "hidden"}`}
        />
        {!preview && (
          <div
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-xs text-slate-300"
            role="status"
          >
            <PreviewStatus {...props} />
          </div>
        )}
      </div>
      {mode === "screenCamera" && preview && (
        <p className="text-center text-xs text-slate-400">{t("studio.recorder.preview.corner")}</p>
      )}
    </div>
  );
}
