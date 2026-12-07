"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DeckVideo, DiagramSummary, LibraryItem, WhiteboardScene, WhiteboardSummary } from "@academy/contracts";
import { Button, ErrorText, Input } from "@/components/ui";
import { api, apiUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { embedOf, type VideoEmbed } from "@/lib/embed";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

// Excalidraw and React Flow need the browser, so they are not rendered on the server.
const ExcalidrawBoard = dynamic(() => import("@/components/whiteboard/excalidraw-board"), { ssr: false });
export const DiagramPicture = dynamic(() => import("@/components/diagram/diagram-view").then((m) => m.DiagramPicture), {
  ssr: false,
});

export type BoardSource = "whiteboard" | "diagram";

declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string | string[];
  }
}

/** A picture of a whiteboard as it is now (for a slide): its drawing on its own background, at most 2400 px. */
export async function whiteboardPicture(token: string, id: string): Promise<{ blob: Blob; title: string }> {
  const { whiteboard } = await api.whiteboard(token, id);
  const elements = whiteboard.scene.elements.filter((e) => !e.isDeleted);
  if (!elements.length) throw new Error("empty_board");
  // Fonts come from our own server, as on the board itself.
  window.EXCALIDRAW_ASSET_PATH = "/excalidraw/";
  const { exportToBlob } = await import("@excalidraw/excalidraw");
  const background =
    typeof whiteboard.scene.appState.viewBackgroundColor === "string"
      ? whiteboard.scene.appState.viewBackgroundColor
      : "#ffffff";
  const blob = await exportToBlob({
    elements: elements as never,
    appState: { exportBackground: true, viewBackgroundColor: background },
    files: whiteboard.scene.files as never,
    mimeType: "image/png",
    maxWidthOrHeight: 2400,
    exportPadding: 32,
  });
  return { blob, title: whiteboard.title };
}

const DIALOG = "fixed inset-0 z-[60] grid place-items-center bg-slate-950/50 p-4 backdrop-blur-sm";

/** Picks one of the organisation's whiteboards or diagrams to put on a slide. */
export function BoardPicker({
  source,
  onPick,
  onClose,
}: {
  source: BoardSource;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const { session } = useAuth();
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const [list, setList] = useState<(WhiteboardSummary | DiagramSummary)[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!session) return;
    (source === "whiteboard"
      ? api.whiteboards(session.token).then((r) => r.whiteboards)
      : api.diagrams(session.token).then((r) => r.diagrams)
    ).then(setList, (e) => setError(errorText(e)));
  }, [session, source, errorText]);
  return (
    <div
      className={DIALOG}
      role="dialog"
      aria-modal
      aria-label={t(`studio.presentations.boards.pick.${source}`)}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div className="flex max-h-[80vh] w-full max-w-lg flex-col gap-3 rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900">
        <h2 className="text-lg font-semibold">{t(`studio.presentations.boards.pick.${source}`)}</h2>
        <ErrorText error={error} />
        {!list ? (
          !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>
        ) : list.length === 0 ? (
          <p className="text-sm text-slate-500">{t(`studio.presentations.boards.none.${source}`)}</p>
        ) : (
          <ul className="-mx-1 min-h-0 flex-1 space-y-1 overflow-y-auto px-1">
            {list.map((b) => (
              <li key={b.id}>
                <button
                  type="button"
                  onClick={() => onPick(b.id)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-sm ring-1 ring-slate-200 hover:bg-sky-50 hover:ring-sky-300 dark:ring-slate-700 dark:hover:bg-slate-800"
                >
                  <span className="min-w-0 truncate font-medium">{b.title}</span>
                  <span className="shrink-0 text-xs text-slate-500">{date(b.updatedAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex justify-end">
          <Button variant="ghost" onClick={onClose}>
            {t("studio.presentations.boards.cancel")}
          </Button>
        </div>
      </div>
    </div>
  );
}

const SAVE_AFTER_MS = 1200;

/**
 * A whiteboard opened from a slide, to change it right there: saved a moment after each change and
 * once more on closing; `onClose` then takes a new picture of it for the slide.
 */
export function WhiteboardDialog({ id, onClose }: { id: string; onClose: (changed: boolean) => void }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [board, setBoard] = useState<{ title: string; scene: WhiteboardScene } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<"saved" | "dirty" | "saving">("saved");
  const scene = useRef<WhiteboardScene | null>(null);
  const changed = useRef(false);
  const token = session?.token;

  useEffect(() => {
    if (!token) return;
    api.whiteboard(token, id).then(
      (r) => setBoard({ title: r.whiteboard.title, scene: r.whiteboard.scene }),
      (e) => setError(errorText(e)),
    );
  }, [token, id, errorText]);

  const save = useCallback(async () => {
    if (!token || !scene.current) return;
    setState("saving");
    try {
      await api.updateWhiteboard(token, id, { scene: scene.current });
      scene.current = null;
      setState("saved");
    } catch (e) {
      setState("dirty");
      setError(errorText(e));
    }
  }, [token, id, errorText]);

  useEffect(() => {
    if (state !== "dirty") return;
    const timer = setTimeout(() => void save(), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [state, save]);

  const close = async () => {
    if (scene.current) await save();
    onClose(changed.current);
  };

  return (
    <div
      className={DIALOG}
      role="dialog"
      aria-modal
      aria-label={board?.title ?? t("studio.presentations.boards.editWhiteboard")}
    >
      <div className="flex size-full max-w-7xl flex-col gap-3 rounded-2xl bg-white p-4 shadow-2xl dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">
            {board?.title ?? t("studio.presentations.boards.editWhiteboard")}
          </h2>
          <span className="text-xs text-slate-500" role="status">
            {state === "saved" ? t("studio.presentations.editor.saved") : t("studio.presentations.editor.saving")}
          </span>
          <Button onClick={() => void close()}>{t("studio.presentations.boards.done")}</Button>
        </div>
        <ErrorText error={error} />
        <div className="min-h-0 flex-1 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
          {board && (
            <ExcalidrawBoard
              scene={board.scene}
              name={board.title}
              onSceneChange={(next) => {
                scene.current = next;
                changed.current = true;
                setState("dirty");
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * A sound or film for a slide: a recording of the Studio (made or uploaded there), or a new file
 * (`onUpload`, which goes into the Studio too, so it plays as a stream however large it is).
 */
export function StudioPicker({
  onPick,
  onUpload,
  onLink,
  onClose,
}: {
  onPick: (video: LibraryItem) => void;
  onUpload: () => void;
  onLink: () => void;
  onClose: () => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [list, setList] = useState<LibraryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!session) return;
    api.library(session.token).then(
      (r) => setList(r.videos.filter((v) => v.status !== "failed")),
      (e) => setError(errorText(e)),
    );
  }, [session, errorText]);
  const minutes = (ms: number | null) =>
    ms ? `${Math.floor(ms / 60_000)}:${String(Math.round((ms % 60_000) / 1000)).padStart(2, "0")}` : "";
  return (
    <div
      className={DIALOG}
      role="dialog"
      aria-modal
      aria-label={t("studio.presentations.media.pick")}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col gap-3 rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="min-w-0 flex-1 text-lg font-semibold">{t("studio.presentations.media.pick")}</h2>
          <Button variant="secondary" onClick={onLink}>
            {t("studio.presentations.media.link")}
          </Button>
          <Button onClick={onUpload}>{t("studio.presentations.media.upload")}</Button>
        </div>
        <p className="text-xs text-slate-500">{t("studio.presentations.media.pickHint")}</p>
        <ErrorText error={error} />
        {!list ? (
          !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>
        ) : list.length === 0 ? (
          <p className="text-sm text-slate-500">{t("studio.presentations.media.noRecordings")}</p>
        ) : (
          <ul className="-mx-1 grid min-h-0 flex-1 grid-cols-2 gap-3 overflow-y-auto px-1 py-1 sm:grid-cols-3">
            {list.map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  onClick={() => onPick(v)}
                  className="group w-full overflow-hidden rounded-xl text-left ring-1 ring-slate-200 hover:ring-2 hover:ring-sky-400 dark:ring-slate-700"
                >
                  <div className="relative grid aspect-video place-items-center bg-gradient-to-br from-sky-100 to-violet-100 dark:from-slate-800 dark:to-slate-700">
                    {v.thumbnailUrl ? (
                      <img src={apiUrl(v.thumbnailUrl)} alt="" className="absolute inset-0 size-full object-cover" />
                    ) : (
                      <span className="text-xs font-medium text-slate-500">
                        {t(
                          v.kind === "audio" ? "studio.presentations.items.audio" : "studio.presentations.items.video",
                        )}
                      </span>
                    )}
                    {v.durationMs ? (
                      <span className="absolute right-1.5 bottom-1.5 rounded bg-black/60 px-1.5 text-[10px] text-white">
                        {minutes(v.durationMs)}
                      </span>
                    ) : null}
                  </div>
                  <div className="space-y-0.5 p-2">
                    <span className="block truncate text-sm font-medium">{v.title || v.originalFilename}</span>
                    {v.status !== "ready" && (
                      <span className="block text-xs text-amber-600">{t("studio.presentations.media.preparing")}</span>
                    )}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex justify-end">
          <Button variant="ghost" onClick={onClose}>
            {t("studio.presentations.boards.cancel")}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** A link to a video on YouTube or Vimeo for a slide: played from there in the provider's player, nothing is copied. */
export function LinkDialog({ onAdd, onClose }: { onAdd: (embed: VideoEmbed) => void; onClose: () => void }) {
  const { t } = useI18n();
  const [link, setLink] = useState("");
  const embed = embedOf(link);
  return (
    <div
      className={DIALOG}
      role="dialog"
      aria-modal
      aria-label={t("studio.presentations.media.link")}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <form
        className="flex w-full max-w-lg flex-col gap-3 rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900"
        onSubmit={(e) => {
          e.preventDefault();
          if (embed) onAdd(embed);
        }}
      >
        <h2 className="text-lg font-semibold">{t("studio.presentations.media.link")}</h2>
        <Input
          autoFocus
          type="url"
          placeholder="https://www.youtube.com/watch?v=…"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          aria-label={t("studio.presentations.media.link")}
        />
        <p className={`text-xs ${link && !embed ? "text-rose-600" : "text-slate-500"}`}>
          {link && !embed
            ? t("studio.presentations.media.linkInvalid")
            : embed
              ? t(
                  embed.provider === "youtube"
                    ? "studio.presentations.media.linkYoutube"
                    : "studio.presentations.media.linkVimeo",
                )
              : t("studio.presentations.media.linkHint")}
        </p>
        <p className="text-xs text-slate-500">{t("studio.presentations.media.linkPrivacy")}</p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t("studio.presentations.boards.cancel")}
          </Button>
          <Button disabled={!embed}>{t("studio.presentations.media.linkAdd")}</Button>
        </div>
      </form>
    </div>
  );
}

const STEPS_SHOWN = ["upload", "transcode", "transcript", "ready"] as const;

/**
 * A film going onto a slide through the Studio: first whether it gets a transcript, then how far it
 * is (uploading, converting, transcribing). Closing it stops nothing; the slide shows the progress too.
 */
export function UploadDialog({
  file,
  state,
  onStart,
  onClose,
}: {
  file: File;
  state: DeckVideo | null;
  onStart: (transcribe: boolean) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [transcribe, setTranscribe] = useState(false);
  const [started, setStarted] = useState(false);
  const mb = (file.size / 1024 / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 });
  // Where it stands: uploading, a step of the Studio's preparation, ready or failed.
  const at =
    !state || state.status === "uploading"
      ? "upload"
      : state.status === "ready"
        ? "ready"
        : state.status === "failed"
          ? "failed"
          : state.step === "transcript"
            ? "transcript"
            : "transcode";
  const steps = STEPS_SHOWN.filter((s) => s !== "transcript" || transcribe);
  const reached = (s: (typeof STEPS_SHOWN)[number]) =>
    at === "ready" || steps.indexOf(s) < steps.indexOf(at as (typeof STEPS_SHOWN)[number]);
  return (
    <div className={DIALOG} role="dialog" aria-modal aria-label={t("studio.presentations.upload.title")}>
      <div className="flex w-full max-w-lg flex-col gap-4 rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900">
        <div>
          <h2 className="text-lg font-semibold">{t("studio.presentations.upload.title")}</h2>
          <p className="truncate text-sm text-slate-500">
            {file.name} · {mb} MB
          </p>
        </div>
        {!started ? (
          <>
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium">{t("studio.presentations.upload.what")}</legend>
              {[false, true].map((on) => (
                <label
                  key={String(on)}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl p-3 ring-1 ${transcribe === on ? "bg-sky-50 ring-sky-300 dark:bg-sky-950/30 dark:ring-sky-800" : "ring-slate-200 dark:ring-slate-700"}`}
                >
                  <input
                    type="radio"
                    name="transcribe"
                    className="mt-1 accent-brand-600"
                    checked={transcribe === on}
                    onChange={() => setTranscribe(on)}
                  />
                  <span>
                    <span className="block text-sm font-medium">
                      {t(on ? "studio.presentations.upload.withTranscript" : "studio.presentations.upload.plain")}
                    </span>
                    <span className="block text-xs text-slate-500">
                      {t(
                        on ? "studio.presentations.upload.withTranscriptHint" : "studio.presentations.upload.plainHint",
                      )}
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>
            <p className="text-xs text-slate-500">{t("studio.presentations.upload.studioHint")}</p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={onClose}>
                {t("studio.presentations.boards.cancel")}
              </Button>
              <Button
                onClick={() => {
                  setStarted(true);
                  onStart(transcribe);
                }}
              >
                {t("studio.presentations.upload.start")}
              </Button>
            </div>
          </>
        ) : (
          <>
            {at === "failed" ? (
              <p className="text-sm text-rose-600">{t("studio.presentations.media.failed")}</p>
            ) : (
              <div className="space-y-2">
                <span className="block h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                  <span
                    className="block h-full rounded-full bg-gradient-to-r from-sky-400 to-teal-400 transition-[width] duration-700"
                    style={{ width: `${at === "ready" ? 100 : (state?.progress ?? 0)}%` }}
                  />
                </span>
                <ol className="space-y-1.5 text-sm">
                  {steps.map((s) => (
                    <li key={s} className="flex items-center gap-2">
                      <span
                        className={`grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-bold ${reached(s) ? "bg-teal-500 text-white" : s === at ? "bg-sky-500 text-white" : "bg-slate-200 text-slate-500 dark:bg-slate-700"}`}
                      >
                        {reached(s) ? "✓" : steps.indexOf(s) + 1}
                      </span>
                      <span className={s === at ? "font-medium" : reached(s) ? "text-slate-500" : "text-slate-400"}>
                        {t(`studio.presentations.upload.steps.${s}`)}
                        {s === at && s !== "ready" && state?.progress !== null && state?.progress !== undefined
                          ? ` · ${t("studio.presentations.media.percent", { percent: state.progress })}`
                          : ""}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
            <p className="text-xs text-slate-500">
              {t(at === "ready" ? "studio.presentations.upload.done" : "studio.presentations.upload.background")}
            </p>
            <div className="flex justify-end">
              <Button onClick={onClose}>
                {t(
                  at === "ready" || at === "failed"
                    ? "studio.presentations.boards.done"
                    : "studio.presentations.upload.close",
                )}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
