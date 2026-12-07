"use client";
// Live session materials: what trainers may show, picked from the organisation's library and courses.
import { useEffect, useState } from "react";
import type {
  AddLiveMaterialRequest,
  CourseDetail,
  CourseSummary,
  DiagramSummary,
  LibraryItem,
  LiveMaterial,
  PresentationSummary,
  WhiteboardSummary,
} from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, ErrorText } from "./ui";
import { courseElement, listElement, minutesOf, note, tabsElement } from "./live-materials-parts";
import { PRESENTABLE_ITEMS, TABS, itemType, keyOf } from "./live-materials-shared";

export { PRESENTABLE_ITEMS, itemType } from "./live-materials-shared";

/** A material picked for a live session: its kind and id, as the API takes it. */
export type MaterialRef = AddLiveMaterialRequest;

/** One line of a list: what it is, and a button for it. */
export function MaterialRow({
  title,
  meta,
  action,
  busy,
  disabled,
  onAction,
}: {
  title: string;
  meta: string;
  action: string;
  busy: boolean;
  disabled: boolean;
  onAction: () => void;
}) {
  const { t } = useI18n();
  return (
    <li className="flex items-center justify-between gap-3 py-2 text-sm">
      <span className="min-w-0">
        <span className="block truncate font-medium">{title}</span>
        {meta && <span className="text-xs text-slate-500">{meta}</span>}
      </span>
      <Button type="button" variant="secondary" disabled={disabled} onClick={onAction}>
        {busy ? t("common.loading") : action}
      </Button>
    </li>
  );
}

/** How a prepared piece is described in a list. */
export function useMaterialMeta() {
  const { t } = useI18n();
  return (m: LiveMaterial) => {
    // A PDF's pages are counted once it is processed.
    if (m.kind === "presentation")
      return m.slides
        ? `${t("live.content.types.presentation")} · ${t("live.content.slides", { count: m.slides })}`
        : t("live.content.types.presentation");
    if (m.kind === "video")
      return m.durationMs
        ? `${t("live.content.types.video")} · ${t("live.content.minutes", { count: Math.max(1, Math.round(m.durationMs / 60000)) })}`
        : t("live.content.types.video");
    if (m.kind === "whiteboard")
      return `${t("live.content.types.whiteboard")} · ${t("live.content.elements", { count: m.elements ?? 0 })}`;
    if (m.kind === "diagram")
      return `${t("live.content.types.diagram")} · ${t("live.content.nodes", { count: m.nodes ?? 0 })}`;
    return `${m.module} · ${t(`live.content.types.${itemType(m.itemType ?? "")}`)}`;
  };
}

/**
 * Everything one may prepare: presentations, whiteboards, diagrams and Studio recordings of the
 * organisation, and items of any course. `onPick` adds (while planning) or adds and shows
 * (in the room).
 */
export function LibraryBrowser({
  token,
  courseId,
  action,
  taken,
  onPick,
}: {
  token: string;
  courseId: string | null;
  action: string;
  taken: Set<string>;
  /** With what the list shows of it (title, and slides, length or module). */
  onPick: (ref: MaterialRef, title: string, meta: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [tab, setTab] = useState<(typeof TABS)[number]>("presentations");
  const [decks, setDecks] = useState<PresentationSummary[] | null>(null);
  const [videos, setVideos] = useState<LibraryItem[] | null>(null);
  const [boards, setBoards] = useState<WhiteboardSummary[] | null>(null);
  const [diagrams, setDiagrams] = useState<DiagramSummary[] | null>(null);
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [course, setCourse] = useState<string>(courseId ?? "");
  const [detail, setDetail] = useState<CourseDetail | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (tab === "presentations" && !decks)
      void api.presentations(token).then(
        (r) => setDecks(r.presentations),
        (e) => setError(errorText(e)),
      );
    if (tab === "whiteboards" && !boards)
      void api.whiteboards(token).then(
        (r) => setBoards(r.whiteboards),
        (e) => setError(errorText(e)),
      );
    if (tab === "diagrams" && !diagrams)
      void api.diagrams(token).then(
        (r) => setDiagrams(r.diagrams),
        (e) => setError(errorText(e)),
      );
    if (tab === "recordings" && !videos)
      void api.library(token).then(
        (r) => setVideos(r.videos.filter((v) => v.status === "ready" && v.kind === "video")),
        (e) => setError(errorText(e)),
      );
    if (tab === "course" && !courses)
      void api.listCourses(token).then(
        (r) => setCourses(r.courses),
        (e) => setError(errorText(e)),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetches a tab's list when the tab is opened; the lists only skip loaded ones, and rerunning when another list arrives would fetch the open tab's list twice while it loads
  }, [tab, errorText]);
  useEffect(() => {
    setDetail(null);
    if (course)
      void api.getCourse(token, course).then(
        (r) => setDetail(r.course),
        (e) => setError(errorText(e)),
      );
  }, [course, token, errorText]);

  const pick = async (ref: MaterialRef, title: string, meta: string) => {
    setBusy(keyOf(ref));
    setError(null);
    try {
      await onPick(ref, title, meta);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const row = (ref: MaterialRef, title: string, meta: string) => {
    const k = keyOf(ref);
    const done = taken.has(k);
    return (
      <MaterialRow
        key={k}
        title={title}
        meta={meta}
        action={done ? t("live.content.added") : action}
        busy={busy === k}
        disabled={busy !== null || done}
        onAction={() => void pick(ref, title, meta)}
      />
    );
  };
  const items =
    detail?.modules.flatMap((m) =>
      m.learningObjects.filter((lo) => PRESENTABLE_ITEMS.includes(lo.type)).map((lo) => ({ lo, module: m.title })),
    ) ?? [];

  return (
    <div>
      {tabsElement(t, tab, setTab)}
      <ErrorText error={error} />
      {tab === "presentations" &&
        listElement(t, decks, note(t("live.content.noPresentations")), (d) =>
          row({ kind: "presentation", id: d.id }, d.title, t("live.content.slides", { count: d.slideCount })),
        )}
      {tab === "whiteboards" &&
        listElement(t, boards, note(t("live.content.noBoards")), (w) =>
          row({ kind: "whiteboard", id: w.id }, w.title, t("live.content.elements", { count: w.elementCount })),
        )}
      {tab === "diagrams" &&
        listElement(t, diagrams, note(t("live.content.noDiagrams")), (d) =>
          row({ kind: "diagram", id: d.id }, d.title, t("live.content.nodes", { count: d.nodeCount })),
        )}
      {tab === "recordings" &&
        listElement(t, videos, note(t("live.content.noRecordings")), (v) =>
          row({ kind: "video", id: v.id }, v.title ?? v.originalFilename, minutesOf(t, v.durationMs)),
        )}
      {tab === "course" && courseElement(t, { course, setCourse, courses, detail, items, row })}
    </div>
  );
}

/** Planning: what the session's trainers will be able to show, in order. */
export function MaterialsEditor({
  token,
  sessionId,
  courseId,
}: {
  token: string;
  sessionId: string;
  courseId: string | null;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const meta = useMaterialMeta();
  const live = api.live(token, sessionId);
  const [materials, setMaterials] = useState<LiveMaterial[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void live.materials().then(
      (r) => setMaterials(r.materials),
      (e) => setError(errorText(e)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- live is rebuilt each render from token and sessionId, which are listed
  }, [token, sessionId, errorText]);

  const save = async (next: LiveMaterial[]) => {
    setError(null);
    const before = materials;
    setMaterials(next);
    try {
      setMaterials((await live.setMaterials({ items: next.map(({ kind, id }) => ({ kind, id })) })).materials);
    } catch (e) {
      setMaterials(before);
      setError(errorText(e));
    }
  };
  const move = (i: number, by: number) => {
    if (!materials) return;
    const next = [...materials];
    const [m] = next.splice(i, 1);
    next.splice(i + by, 0, m!);
    void save(next);
  };
  const iconButton =
    "rounded-md px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30 dark:hover:bg-slate-800 dark:hover:text-white";

  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">{t("live.materials.title")}</h3>
      <p className="text-xs text-slate-500">{courseId ? t("live.materials.hintCourse") : t("live.materials.hint")}</p>
      <ErrorText error={error} />
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {materials === null && <li className="py-2 text-sm text-slate-500">{t("common.loading")}</li>}
        {materials?.length === 0 && <li className="py-2 text-sm text-slate-500">{t("live.materials.empty")}</li>}
        {materials?.map((m, i) => (
          <li key={keyOf(m)} className="flex items-center gap-2 py-2 text-sm">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{m.title}</span>
              <span className="text-xs text-slate-500">{meta(m)}</span>
            </span>
            <button
              type="button"
              className={iconButton}
              disabled={i === 0}
              onClick={() => move(i, -1)}
              aria-label={t("live.materials.up", { title: m.title })}
            >
              ↑
            </button>
            <button
              type="button"
              className={iconButton}
              disabled={i === materials.length - 1}
              onClick={() => move(i, 1)}
              aria-label={t("live.materials.down", { title: m.title })}
            >
              ↓
            </button>
            <button
              type="button"
              className={iconButton}
              onClick={() => void save(materials.filter((x) => x !== m))}
              aria-label={t("live.materials.remove", { title: m.title })}
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
      <Button type="button" variant="secondary" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
        {adding ? t("live.materials.done") : `＋ ${t("live.materials.add")}`}
      </Button>
      {adding && materials && (
        <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
          <LibraryBrowser
            token={token}
            courseId={courseId}
            action={t("live.materials.addOne")}
            taken={new Set(materials.map(keyOf))}
            onPick={async (ref) => setMaterials((await live.addMaterial(ref)).materials)}
          />
        </div>
      )}
    </section>
  );
}
