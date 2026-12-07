"use client";

/**
 * The live stage's content: what a presenter shows (PresentedView), a breakout room's board (RoomBoard) and the
 * picker for what to show. The synced video, the room board and the shared board loader are parts in live-content/.
 */
import { useEffect, useRef, useState } from "react";
import type { CourseDetail, LiveMaterial, Presenting, PresentedMaterial, WhiteboardScene } from "@academy/contracts";
import { api, saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { DiagramStage } from "./diagram/diagram-view";
import {
  LibraryBrowser,
  MaterialRow,
  PRESENTABLE_ITEMS,
  itemType,
  useMaterialMeta,
  type MaterialRef,
} from "./live-materials";
import { LiveBoard, SAVE_BOARD_AFTER_MS, type Live } from "./live-content/shared";
import { SyncedVideo } from "./live-content/synced-video";
import { Markdown } from "./markdown";
import { DeckPlayer } from "./presentations/deck-player";
import { PdfViewer } from "./presentations/pdf-viewer";
import { Button, ErrorText } from "./ui";
import type { BoardChannel } from "./whiteboard/live-board";

export { RoomBoard } from "./live-content/room-board";

type Shown = Exclude<Presenting, { kind: "screen" }>;

/** Which piece of content is on the stage (not where in it): a new one means loading it. */
const contentKey = (p: Shown) =>
  p.kind === "presentation"
    ? p.presentationId
    : p.kind === "video"
      ? p.videoAssetId
      : p.kind === "whiteboard"
        ? p.whiteboardId
        : p.kind === "diagram"
          ? p.diagramId
          : p.learningObjectId;

/** The presenter's board is saved as it is drawn on, a moment after each change. */
function useBoardSaver(token: string, whiteboardId: string | null) {
  const pending = useRef<WhiteboardScene | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const save = () => {
    timer.current = null;
    const scene = pending.current;
    pending.current = null;
    if (scene && whiteboardId) void api.updateWhiteboard(token, whiteboardId, { scene }).catch(() => {});
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      save();
    },
    // Saves what is left when the board leaves the stage.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `save` is new on every render; the cleanup must flush only when the board leaves, with the `save` of that board.
    [whiteboardId],
  );
  return (scene: WhiteboardScene) => {
    pending.current = scene;
    timer.current ??= setTimeout(save, SAVE_BOARD_AFTER_MS);
  };
}

/** The whiteboard whose changes this person saves: only the presenter's own board on the stage. */
const boardOf = (presenting: Shown, mine: boolean) =>
  mine && presenting.kind === "whiteboard" ? presenting.whiteboardId : null;

/** The slide a presentation is on (else the first). */
const slideOf = (presenting: Shown) => (presenting.kind === "presentation" ? presenting.slide : 0);

/** What a presenter shows from the library or a course, for everyone on the stage. */
export function PresentedView({
  presenting,
  mine,
  actions,
  token,
  board,
}: {
  presenting: Shown;
  mine: boolean;
  actions: Live;
  token: string;
  board: BoardChannel;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [material, setMaterial] = useState<PresentedMaterial | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = contentKey(presenting);
  useEffect(() => {
    setMaterial(null);
    setError(null);
    actions.presentingContent().then(
      (r) => setMaterial(r.material),
      (e) => setError(errorText(e)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Loads for a new piece of content only, not each slide or jump; a new `actions` for the same session must not reload and blank the stage.
  }, [key, errorText]);

  const saveBoard = useBoardSaver(token, boardOf(presenting, mine));
  const slide = slideOf(presenting);
  const onSlide = (n: number | null) => {
    if (mine && n !== null && n !== slide) void actions.updatePresenting({ slide: n }).catch(() => {});
  };

  if (error)
    return (
      <div className="p-4">
        <ErrorText error={error} />
      </div>
    );
  if (!material)
    return <p className="flex size-full items-center justify-center text-sm text-slate-400">{t("common.loading")}</p>;
  if (material.kind === "presentation") {
    const p = material.presentation;
    if (p.kind === "pdf") {
      return p.fileUrl ? (
        <PdfViewer
          fileUrl={p.fileUrl}
          follow={slide}
          onSlide={mine ? onSlide : undefined}
          stageRole="content"
          thumbnails={false}
          controls={mine}
          className="size-full bg-white!"
        />
      ) : (
        <p className="flex size-full items-center justify-center text-sm text-slate-400">
          {t("studio.presentations.noFile")}
        </p>
      );
    }
    return p.deck ? (
      <DeckPlayer
        deck={p.deck}
        imageBase={p.imageBase}
        videos={p.videos}
        follow={slide}
        onSlide={mine ? onSlide : undefined}
        presenter={mine}
        className="size-full"
      />
    ) : null;
  }
  if (material.kind === "video" && presenting.kind === "video") {
    return (
      <SyncedVideo
        material={material}
        state={presenting}
        mine={mine}
        onControl={(playing, positionMs) => void actions.updatePresenting({ playing, positionMs }).catch(() => {})}
      />
    );
  }
  if (material.kind === "whiteboard") {
    return (
      <div className="size-full overflow-hidden rounded-lg bg-white">
        <LiveBoard
          whiteboardId={material.whiteboardId}
          scene={material.scene}
          editable={mine}
          name={presenting.kind === "whiteboard" ? presenting.title : ""}
          channel={board}
          onSave={mine ? saveBoard : undefined}
        />
      </div>
    );
  }
  if (material.kind === "diagram" && presenting.kind === "diagram") {
    return (
      <div className="size-full overflow-hidden rounded-lg bg-white" aria-label={presenting.title}>
        <DiagramStage
          diagram={material.diagram}
          step={presenting.step}
          onStep={mine ? (step) => void actions.updatePresenting({ step }).catch(() => {}) : undefined}
          download={(f) =>
            void actions.presentingFile(f.id).then(
              (blob) => saveBlob(blob, f.filename),
              (e) => setError(errorText(e)),
            )
          }
        />
      </div>
    );
  }
  if (material.kind === "reading") {
    return (
      <article className="size-full overflow-y-auto bg-white p-6 text-slate-900 dark:bg-slate-900 dark:text-slate-100">
        <h2 className="mb-3 text-xl font-semibold">{material.title}</h2>
        <Markdown mascot>{material.body}</Markdown>
      </article>
    );
  }
  return null;
}

/**
 * Choosing what to show: what was prepared for the session, the items of its course, or
 * (added on the spot) a PDF from one's computer, a new whiteboard or something from the library.
 */
export function ContentPicker({
  token,
  actions,
  courseId,
  sessionTitle,
  onDone,
  embedded = false,
}: {
  token: string;
  actions: Live;
  courseId: string | null;
  sessionTitle: string;
  onDone: () => void;
  /** Inside the room's side panel: no card or heading of its own. */
  embedded?: boolean;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const meta = useMaterialMeta();
  const [materials, setMaterials] = useState<LiveMaterial[] | null>(null);
  const [detail, setDetail] = useState<CourseDetail | null>(null);
  const [library, setLibrary] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void actions.materials().then(
      (r) => setMaterials(r.materials),
      (e) => setError(errorText(e)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- The session's materials are loaded once when the picker opens; a new `actions` for the same session needs no reload.
  }, [errorText]);
  useEffect(() => {
    setDetail(null);
    if (courseId)
      void api.getCourse(token, courseId).then(
        (r) => setDetail(r.course),
        (e) => setError(errorText(e)),
      );
  }, [courseId, token, errorText]);

  const run = async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await work();
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const present = async (ref: MaterialRef) => {
    await actions.present(
      ref.kind === "presentation"
        ? { kind: "presentation", presentationId: ref.id }
        : ref.kind === "video"
          ? { kind: "video", videoAssetId: ref.id }
          : ref.kind === "whiteboard"
            ? { kind: "whiteboard", whiteboardId: ref.id }
            : ref.kind === "diagram"
              ? { kind: "diagram", diagramId: ref.id }
              : { kind: "item", learningObjectId: ref.id },
    );
  };
  /** Something new in the room joins the prepared list first, then goes on the stage. */
  const addAndShow = async (ref: MaterialRef) => {
    setMaterials((await actions.addMaterial(ref)).materials);
    await present(ref);
  };

  const newBoard = () =>
    run("new-board", async () => {
      const { whiteboard } = await api.createWhiteboard(token, { title: sessionTitle.slice(0, 200) });
      await addAndShow({ kind: "whiteboard", id: whiteboard.id });
    });
  const upload = (f: File) =>
    run(f.name, async () => {
      const { presentation } = await api.createPresentation(token, {
        kind: "pdf",
        title: f.name.replace(/\.pdf$/i, "").slice(0, 200) || "PDF",
      });
      await api.uploadPresentationFile(token, presentation.id, f);
      await addAndShow({ kind: "presentation", id: presentation.id });
    });

  const prepared = new Set((materials ?? []).map((m) => `${m.kind}:${m.id}`));
  const items = (
    detail?.modules.flatMap((m) =>
      m.learningObjects.filter((lo) => PRESENTABLE_ITEMS.includes(lo.type)).map((lo) => ({ lo, module: m.title })),
    ) ?? []
  ).filter(({ lo }) => !prepared.has(`item:${lo.id}`));
  const list = "divide-y divide-slate-100 dark:divide-slate-800";
  const heading = "mt-4 mb-1 text-xs font-semibold tracking-wide text-slate-500 uppercase";

  return (
    <div
      className={
        embedded ? "" : "rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
      }
    >
      {!embedded && (
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="font-medium">{t("live.content.title")}</h2>
          <button
            type="button"
            onClick={onDone}
            aria-label={t("common.close")}
            className="text-slate-500 hover:text-slate-900 dark:hover:text-white"
          >
            ✕
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={busy !== null} onClick={() => file.current?.click()}>
          ⬆ {t("live.content.uploadPdf")}
        </Button>
        <Button variant="secondary" disabled={busy !== null} onClick={() => void newBoard()}>
          ＋ {t("live.content.newBoard")}
        </Button>
      </div>
      <input
        ref={file}
        type="file"
        accept="application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void upload(f);
        }}
      />
      <ErrorText error={error} />
      <h3 className={heading}>{t("live.content.prepared")}</h3>
      <ul className={list}>
        {materials === null && <li className="py-2 text-sm text-slate-500">{t("common.loading")}</li>}
        {materials?.length === 0 && <li className="py-2 text-sm text-slate-500">{t("live.content.preparedEmpty")}</li>}
        {materials?.map((m) => (
          <MaterialRow
            key={`${m.kind}:${m.id}`}
            title={m.title}
            meta={meta(m)}
            action={t("live.content.show")}
            busy={busy === m.id}
            disabled={busy !== null}
            onAction={() => void run(m.id, () => present(m))}
          />
        ))}
      </ul>
      {detail && (
        <>
          <h3 className={heading}>{t("live.content.fromCourse", { course: detail.title })}</h3>
          <ul className={list}>
            {items.length === 0 && <li className="py-2 text-sm text-slate-500">{t("live.content.noItems")}</li>}
            {items.map(({ lo, module }) => (
              <MaterialRow
                key={lo.id}
                title={lo.title}
                meta={`${module} · ${t(`live.content.types.${itemType(lo.type)}`)}`}
                action={t("live.content.show")}
                busy={busy === lo.id}
                disabled={busy !== null}
                onAction={() => void run(lo.id, () => present({ kind: "item", id: lo.id }))}
              />
            ))}
          </ul>
        </>
      )}
      <button
        type="button"
        onClick={() => setLibrary((l) => !l)}
        aria-expanded={library}
        className="mt-4 text-sm font-medium text-teal-700 hover:underline dark:text-teal-300"
      >
        {library ? t("live.content.hideLibrary") : t("live.content.library")}
      </button>
      {library && materials && (
        <div className="mt-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
          <LibraryBrowser
            token={token}
            courseId={courseId}
            action={t("live.content.show")}
            taken={prepared}
            onPick={(ref) => run(`${ref.kind}:${ref.id}`, () => addAndShow(ref))}
          />
        </div>
      )}
    </div>
  );
}
