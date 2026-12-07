"use client";

/** Reviewing a finished recording: play it, name it, save it to the library or download it. */

import { Button } from "@/components/ui";
import { extensionOf, SMALL, type PanelProps } from "./common";
import type { Take } from "./machine";

/** The review of `result`; saving shows its progress, a failed upload offers to try again. */
export function ReviewPanel({ state, actions, t, result }: PanelProps & { result: Take }) {
  const { title, uploadPct, upload } = state;
  return (
    <div className="grid items-start gap-4 @2xl:grid-cols-2">
      <div className="min-w-0">
        {result.blob.type.startsWith("audio") ? (
          <audio src={result.url} controls className="w-full" />
        ) : (
          <video src={result.url} controls playsInline className="aspect-video w-full rounded bg-black" />
        )}
      </div>
      <div className="min-w-0 space-y-3">
        <label className="space-y-1 text-xs">
          <span className="block text-slate-300">{t("studio.recorder.titleLabel")}</span>
          <input
            maxLength={200}
            value={title}
            onChange={(e) => actions.setTitle(e.target.value)}
            className="w-full rounded-md border border-slate-600 bg-slate-800 px-2 py-1.5 text-sm text-white"
          />
        </label>
        <Button
          className="w-full !bg-teal-500 !text-slate-950 hover:!bg-teal-400"
          onClick={actions.save}
          disabled={uploadPct !== null}
        >
          {uploadPct !== null
            ? t("studio.uploading", { percent: Math.round(uploadPct * 100) })
            : upload
              ? t("studio.recorder.retry")
              : t("studio.recorder.save")}
        </Button>
        <div className="flex flex-wrap gap-1">
          <a
            href={result.url}
            download={`${title.trim() || "recording"}.${extensionOf(result.blob.type)}`}
            className={`rounded-md ${SMALL} font-semibold hover:bg-slate-800`}
          >
            {t("studio.recorder.download")}
          </a>
          <Button
            variant="ghost"
            className={`${SMALL} !text-slate-100 hover:bg-slate-800`}
            onClick={actions.reset}
            disabled={uploadPct !== null}
          >
            {t("studio.recorder.again")}
          </Button>
        </div>
      </div>
    </div>
  );
}
