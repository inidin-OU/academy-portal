"use client";

// The Studio library: a recording's card with its picture, facts and actions, and inserting it into a course.
import Link from "next/link";
import { useEffect, useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import type { CourseDetail, CourseSummary, LibraryItem } from "@academy/contracts";
import { TranslateDialog } from "@/components/studio/ai-avatars";
import { CaptionsDialog } from "@/components/course-translation";
import { factsElement, pictureElement } from "./library-card-parts";
import { Button, Card, ErrorText, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { editorHref } from "./video-editor";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { FormDialog } from "@/components/form-dialog";
import { PROVIDER_NAMES } from "@/components/integration-settings";

/** A recording's title, or its file name without the extension. */
export const itemTitle = (v: Pick<LibraryItem, "title" | "originalFilename">) =>
  v.title ?? v.originalFilename.replace(/\.[^.]+$/, "");

/** An upload that has not arrived after this long was left (its page closed): the library stops waiting for it. */
const UPLOAD_GIVEN_UP_MS = 6 * 3600 * 1000;
/** Whether a recording is still on its way (uploading, queued or processing): the library waits for it. */
export const busyStatus = (v: LibraryItem) =>
  v.status === "queued" ||
  v.status === "processing" ||
  (v.status === "uploading" && Date.now() - Date.parse(v.createdAt) < UPLOAD_GIVEN_UP_MS);

/** Puts a library recording into a section of one of the organisation's courses. */
function InsertDialog({
  item,
  onDone,
  onCancel,
}: {
  item: LibraryItem;
  onDone: (course: { id: string; title: string }) => void;
  onCancel: () => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [moduleId, setModuleId] = useState("");
  const [title, setTitle] = useState(itemTitle(item));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    api.listCourses(session.token).then(
      (r) => setCourses(r.courses.filter((c) => c.status !== "archived")),
      (e) => setError(errorText(e)),
    );
  }, [session, errorText]);

  async function pickCourse(id: string) {
    setCourse(null);
    setModuleId("");
    if (!session || !id) return;
    try {
      const c = (await api.getCourse(session.token, id)).course;
      setCourse(c);
      setModuleId(c.modules[0]?.id ?? "");
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!session || !course || !moduleId) return;
    setBusy(true);
    setError(null);
    try {
      await api.insertVideo(session.token, item.id, { moduleId, title: title.trim() });
      onDone({ id: course.id, title: course.title });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-sm font-medium">{t("studio.insert.title", { title: itemTitle(item) })}</p>
      {courses && courses.length === 0 ? (
        <p className="text-sm text-slate-500">{t("studio.insert.noCourses")}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 [&>*]:min-w-0">
          <Field label={t("studio.insert.course")}>
            <Select required defaultValue="" onChange={(e) => void pickCourse(e.target.value)}>
              <option value="" disabled>
                {t("studio.insert.chooseCourse")}
              </option>
              {courses?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </Select>
          </Field>
          {course && course.modules.length > 0 && (
            <Field label={t("studio.insert.section")}>
              <Select value={moduleId} onChange={(e) => setModuleId(e.target.value)}>
                {course.modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.position}. {m.title}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
      )}
      {course && course.modules.length === 0 && (
        <p className="text-sm text-slate-500">{t("studio.insert.noSections")}</p>
      )}
      <Field label={t("studio.insert.itemTitle")}>
        <Input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      {item.usedIn && <p className="text-xs text-slate-500">{t("studio.insert.copyNote")}</p>}
      <ErrorText error={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="secondary" disabled={busy || !moduleId || !title.trim()}>
          {t("studio.insert.submit")}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}

const ICONS = {
  play: <path d="M7 4.5v15l12-7.5z" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  rename: <path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" />,
  cut: (
    <>
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12" />
    </>
  ),
  editor: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 10h18M3 15h18M9 5v5M15 10v5M7 15v4" />
    </>
  ),
  insert: (
    <path d="M4 18.5V5.5A1.5 1.5 0 0 1 5.5 4H20v13H5.5A1.5 1.5 0 0 0 4 18.5 1.5 1.5 0 0 0 5.5 20H20M12 7.5v6M9 10.5h6" />
  ),
  subtitles: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M7 12h3M13 12h4M7 15.5h6M16 15.5h1" />
    </>
  ),
  translate: <path d="M4 5h8M8 3v2M5.5 5c.5 3 2.5 5.5 6 7M10.5 5c-.7 3.5-3 6.5-6.5 8M13 21l4-9 4 9M14.5 18h5" />,
  reprocess: <path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4" />,
  delete: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
};

interface Action {
  icon: keyof typeof ICONS;
  label: string;
  /** Shown under the label in the tooltip. */
  hint?: string;
  tone?: "accent" | "danger";
  /** For actions that open something in the card. */
  pressed?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  href?: string;
  newTab?: boolean;
}

/** A recording's actions as a row of icons; hovering or focusing one says what it does. */
function ActionBar({ actions, last }: { actions: (Action | false)[]; last: Action }) {
  const shown = actions.filter((a): a is Action => !!a);
  return (
    <div className="mt-auto flex items-center gap-0.5 border-t border-slate-100 pt-2 dark:border-slate-800">
      {shown.map((a, i) => (
        <ActionIcon key={a.icon} action={a} align={i < shown.length / 2 ? "start" : "end"} />
      ))}
      <span className="ml-auto" />
      <ActionIcon action={last} align="end" />
    </div>
  );
}

function ActionIcon({ action: a, align }: { action: Action; align: "start" | "end" }) {
  const look = `grid size-8 place-items-center rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
    a.pressed
      ? "bg-brand-50 text-brand-700 dark:bg-slate-800 dark:text-white"
      : a.tone === "danger"
        ? "text-red-600 hover:bg-red-50 enabled:hover:text-red-700 dark:hover:bg-red-950"
        : a.tone === "accent"
          ? "text-teal-700 hover:bg-teal-50 dark:text-teal-300 dark:hover:bg-slate-800"
          : "text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
  }`;
  const icon = (
    <svg
      viewBox="0 0 24 24"
      className="size-[18px]"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {ICONS[a.icon]}
    </svg>
  );
  return (
    <span className="group relative">
      {a.href && a.newTab ? (
        <a href={a.href} target="_blank" rel="noopener" aria-label={a.label} className={look}>
          {icon}
        </a>
      ) : a.href ? (
        <Link href={a.href} aria-label={a.label} className={look}>
          {icon}
        </Link>
      ) : (
        <button
          type="button"
          aria-label={a.label}
          aria-pressed={a.pressed}
          disabled={a.disabled}
          onClick={a.onClick}
          className={look}
        >
          {icon}
        </button>
      )}
      <span
        role="tooltip"
        className={`pointer-events-none invisible absolute bottom-full z-20 mb-1.5 w-max max-w-56 rounded-md bg-slate-900 px-2 py-1 text-xs text-white opacity-0 shadow-lg transition-opacity group-hover:visible group-hover:opacity-100 group-has-[:focus-visible]:visible group-has-[:focus-visible]:opacity-100 dark:bg-slate-100 dark:text-slate-900 ${
          align === "start" ? "left-0" : "right-0"
        }`}
      >
        <span className="font-medium">{a.label}</span>
        {a.hint && <span className="mt-0.5 block text-slate-300 dark:text-slate-600">{a.hint}</span>}
      </span>
    </span>
  );
}

/** Which window of a card is open, or its player. */
type Open = "play" | "rename" | "insert" | "translate" | "captions" | null;

/** What a card's actions work with: the recording, what is open, and the card's own steps. */
interface CardActs {
  item: LibraryItem;
  open: Open;
  t: ReturnType<typeof useI18n>["t"];
  setOpen: Dispatch<SetStateAction<Open>>;
  reprocess: () => void;
  startRename: () => void;
}

/** A recording's actions before delete: those its status allows (false where it does not). */
function cardActions({ item, open, t, setOpen, reprocess, startRename }: CardActs): (Action | false)[] {
  const ready = item.status === "ready";
  return [
    ready && {
      icon: open === "play" ? "close" : "play",
      label: t(open === "play" ? "studio.actions.hide" : "studio.actions.play"),
      pressed: open === "play",
      onClick: () => setOpen(open === "play" ? null : "play"),
    },
    {
      icon: "rename",
      label: t("studio.actions.rename"),
      pressed: open === "rename",
      onClick: startRename,
    },
    ready && { icon: "cut", label: t("studio.actions.edit"), href: `/studio/recordings/${item.id}` },
    ready &&
      item.kind !== "audio" && {
        icon: "editor",
        label: t("studio.actions.openEditor"),
        hint: t("studio.actions.openEditorHint"),
        href: editorHref([item.id]),
        newTab: true,
      },
    item.status !== "failed" &&
      item.status !== "uploading" && {
        icon: "insert",
        label: t("studio.actions.insert"),
        tone: "accent",
        pressed: open === "insert",
        onClick: () => setOpen("insert"),
      },
    ready && {
      icon: "subtitles",
      label: t("studio.actions.subtitles"),
      hint: t("studio.actions.subtitlesHint"),
      pressed: open === "captions",
      onClick: () => setOpen("captions"),
    },
    ready &&
      item.kind === "video" && {
        icon: "translate",
        label: t("studio.actions.translate"),
        hint: t("studio.actions.translateHint"),
        pressed: open === "translate",
        onClick: () => setOpen("translate"),
      },
    (item.status === "ready" || item.status === "failed") && {
      icon: "reprocess",
      label: t("studio.actions.reprocess"),
      hint: t("studio.actions.reprocessHint"),
      onClick: reprocess,
    },
  ];
}

/** A recording in the library: its picture or player, what it is, and what can be done with it. */
export function LibraryCard({
  item,
  onChanged,
  onNotice,
}: {
  item: LibraryItem;
  onChanged: () => void;
  onNotice: (n: { text: string; href?: string }) => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [open, setOpen] = useState<Open>(null);
  const [title, setTitle] = useState(itemTitle(item));
  const [error, setError] = useState<string | null>(null);

  /** False keeps the window open with the error in it. */
  async function rename() {
    if (!session) return false;
    try {
      await api.renameVideo(session.token, item.id, title.trim());
      setOpen(null);
      onChanged();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  }

  async function reprocess() {
    if (!session) return;
    try {
      await api.reprocessVideo(session.token, item.id);
      onChanged();
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function remove() {
    if (!session || !(await askConfirm(t("studio.deleteConfirm", { title: itemTitle(item) })))) return;
    try {
      const { atProviders } = await api.deleteVideo(session.token, item.id);
      // The copy at the AI video provider goes too, where its API allows (ADR 0315).
      const queued = atProviders
        .filter((p) => p.status === "queued")
        .map((p) => PROVIDER_NAMES[p.provider as keyof typeof PROVIDER_NAMES] ?? p.provider);
      const kept = atProviders
        .filter((p) => p.status === "not_supported")
        .map((p) => PROVIDER_NAMES[p.provider as keyof typeof PROVIDER_NAMES] ?? p.provider);
      const lines = [
        ...(queued.length ? [t("studio.deletedAtProvider", { providers: queued.join(", ") })] : []),
        ...kept.map((provider) => t("studio.deletedKeptAtProvider", { provider })),
      ];
      if (lines.length) onNotice({ text: lines.join(" ") });
      onChanged();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <li>
      <Card className="flex h-full flex-col gap-3">
        {pictureElement(item, open === "play", itemTitle(item))}
        {factsElement(item, t, itemTitle(item))}
        <ActionBar
          actions={cardActions({
            item,
            open,
            t,
            setOpen,
            reprocess,
            startRename: () => (setTitle(itemTitle(item)), setError(null), setOpen("rename")),
          })}
          last={{
            icon: "delete",
            label: t("studio.actions.delete"),
            hint: item.usedIn ? t("studio.inUse") : undefined,
            tone: "danger",
            disabled: !!item.usedIn,
            onClick: remove,
          }}
        />
        {/* Renaming, subtitles, translating and inserting into a course open in windows (nothing unfolds inside the card). */}
        <FormDialog
          open={open === "rename"}
          onClose={() => (setOpen(null), setError(null))}
          title={t("studio.actions.rename")}
          onSubmit={rename}
          submitLabel={t("common.save")}
          submitDisabled={!title.trim()}
          error={error}
          dirty={title.trim() !== itemTitle(item)}
        >
          <Field label={t("studio.renameLabel")}>
            <Input required autoFocus maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
        </FormDialog>
        <FormDialog
          open={open === "captions"}
          onClose={() => setOpen(null)}
          size="lg"
          title={`${t("studio.actions.subtitles")}: ${itemTitle(item)}`}
        >
          <CaptionsDialog videoId={item.id} onClose={() => setOpen(null)} />
        </FormDialog>
        <FormDialog
          open={open === "translate"}
          onClose={() => setOpen(null)}
          size="lg"
          title={`${t("studio.actions.translate")}: ${itemTitle(item)}`}
        >
          <div className="space-y-3">
            {!item.aiProvider && (
              <p className="font-mono text-xs text-slate-500 select-all">{t("studio.videoId", { id: item.id })}</p>
            )}
            <TranslateDialog
              item={item}
              onCancel={() => setOpen(null)}
              onDone={(job) => {
                setOpen(null);
                onNotice({ text: t("studio.ai.started", { title: job.title }), href: "/studio#avatars" });
              }}
            />
          </div>
        </FormDialog>
        <FormDialog open={open === "insert"} onClose={() => setOpen(null)} size="lg" title={t("studio.actions.insert")}>
          <InsertDialog
            item={item}
            onCancel={() => setOpen(null)}
            onDone={(course) => {
              setOpen(null);
              onNotice({
                text: t("studio.insert.done", { course: course.title }),
                href: `/author/${course.id}#content`,
              });
              onChanged();
            }}
          />
        </FormDialog>
        <ErrorText error={error} />
      </Card>
    </li>
  );
}
