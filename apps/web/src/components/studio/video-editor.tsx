"use client";

import { useEffect, useState } from "react";
import type { LibraryItem } from "@academy/contracts";
import { formatTime } from "@/components/video-player";
import { MoreText } from "@/components/more-text";
import { buttonClass, Card, ErrorText } from "@/components/ui";
import { api, apiUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** The editor with these recordings (from the Studio library) loaded; the first goes on the timeline. */
export const editorHref = (videoIds: string[] = []) =>
  `/editor${videoIds.length ? `?${videoIds.map((id) => `video=${encodeURIComponent(id)}`).join("&")}` : ""}#/new`;

/** Whether the editor is installed on this server (it is built with the web app; see scripts/build-editor.mjs). */
function useEditorInstalled(): boolean | null {
  const [installed, setInstalled] = useState<boolean | null>(null);
  useEffect(() => {
    fetch("/editor/index.html", { method: "HEAD" }).then(
      (r) => setInstalled(r.ok),
      () => setInstalled(false),
    );
  }, []);
  return installed;
}

/**
 * Studio → Edit: a multi-track video editor (OpenReel, open source) for proper training videos:
 * several video and audio tracks, the sound separated from the picture, voice-overs, titles,
 * transitions. Recordings from the library open in it; exports are saved back to the library.
 */
export function VideoEditorTab() {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const installed = useEditorInstalled();
  const [videos, setVideos] = useState<LibraryItem[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    api.library(session.token).then(
      (r) => setVideos(r.videos.filter((v) => v.status === "ready" && v.kind !== "audio")),
      (err) => setError(errorText(err)),
    );
    // errorText changes every render.
  }, [session, errorText]);

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const open = (ids: string[]) => window.open(editorHref(ids), "_blank", "noopener");

  return (
    <div className="space-y-5">
      <Card className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 max-w-2xl">
            <h2 className="font-semibold text-brand-600">{t("studio.videoEditor.title")}</h2>
            <MoreText
              className="mt-1 text-sm text-slate-600 dark:text-slate-400"
              text={t("studio.videoEditor.intro")}
            />
          </div>
          <button type="button" className={buttonClass()} disabled={!installed} onClick={() => open([])}>
            {t("studio.videoEditor.openEmpty")}
          </button>
        </div>
        <ul className="grid gap-x-6 gap-y-1 text-sm text-slate-600 sm:grid-cols-2 dark:text-slate-400">
          {(["tracks", "audio", "voiceover", "titles", "color", "save"] as const).map((k) => (
            <li key={k} className="flex gap-2">
              <span className="text-teal-600" aria-hidden>
                ✓
              </span>
              {t(`studio.videoEditor.features.${k}`)}
            </li>
          ))}
        </ul>
        <p className="text-xs text-slate-500">
          {t("studio.videoEditor.browser")}{" "}
          <a
            href="https://github.com/Augani/openreel-video"
            target="_blank"
            rel="noopener noreferrer"
            className="underline"
          >
            {t("studio.videoEditor.credit")}
          </a>
        </p>
        {installed === false && (
          <p className="text-sm text-amber-700 dark:text-amber-300">{t("studio.videoEditor.notInstalled")}</p>
        )}
      </Card>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-semibold">{t("studio.videoEditor.fromLibrary")}</h2>
          <p className="text-sm text-slate-500">{t("studio.videoEditor.fromLibraryHint")}</p>
        </div>
        <button
          type="button"
          className={buttonClass("secondary")}
          disabled={!installed || !picked.length}
          onClick={() => open(picked)}
        >
          {t("studio.videoEditor.openPicked", { count: picked.length })}
        </button>
      </div>
      <ErrorText error={error} />
      {videos?.length === 0 && <p className="text-sm text-slate-500">{t("studio.videoEditor.noRecordings")}</p>}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {videos?.map((v) => {
          const on = picked.includes(v.id);
          const picture = v.thumbnailUrl ?? v.waveformUrl;
          return (
            <li key={v.id}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => toggle(v.id)}
                className={`w-full overflow-hidden rounded-xl border-2 text-left ${on ? "border-teal-500" : "border-slate-200 hover:border-slate-300 dark:border-slate-700"}`}
              >
                <div className="relative aspect-video bg-slate-100 dark:bg-slate-800">
                  {picture && <img src={apiUrl(picture)} alt="" className="size-full object-cover" />}
                  {v.durationMs !== null && (
                    <span className="absolute right-1.5 bottom-1.5 rounded bg-black/70 px-1.5 py-0.5 text-xs text-white tabular-nums">
                      {formatTime(v.durationMs)}
                    </span>
                  )}
                  {on && (
                    <span className="absolute top-1.5 left-1.5 grid size-6 place-items-center rounded-full bg-teal-500 text-xs font-bold text-white">
                      {picked.indexOf(v.id) + 1}
                    </span>
                  )}
                </div>
                <p className="truncate px-2 py-1.5 text-sm">{v.title ?? v.originalFilename}</p>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
