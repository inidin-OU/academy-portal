"use client";

import { ClampMore } from "@/components/clamp-more";
import { Fold } from "@/components/fold";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { Editor } from "@tiptap/react";
import { richText, type LearnerNote, type MyNote, type RichNode } from "@academy/contracts";
import { Button, Card, ErrorText, Input, Select } from "@/components/ui";
import { RichEditorBox, RichToolbar } from "@/components/presentations/rich-editor";
import { RichText } from "@/components/presentations/rich-text";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";

export interface NoteAnchor {
  slide?: number;
  positionMs?: number;
}

const EMPTY: RichNode = { type: "doc", content: [{ type: "paragraph" }] };

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** "Slide 3" or "1:05", for a note's place in the lesson. */
function useAnchorLabel() {
  const { t } = useI18n();
  return (a: { slide?: number | null; positionMs?: number | null }) =>
    a.slide !== undefined && a.slide !== null
      ? t("learn.notes.slide", { n: a.slide + 1 })
      : a.positionMs !== undefined && a.positionMs !== null
        ? clock(a.positionMs)
        : null;
}

const noteHref = (n: LearnerNote) =>
  `/learn/${n.courseId}/${n.learningObjectId}${n.slide !== null ? `?slide=${n.slide + 1}` : n.positionMs !== null ? `?t=${n.positionMs}` : ""}`;

function NoteEditor({
  initial,
  busy,
  onSave,
  onCancel,
}: {
  initial: RichNode;
  busy: boolean;
  onSave: (doc: RichNode) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [doc, setDoc] = useState(initial);
  const [editor, setEditor] = useState<Editor | null>(null);
  const empty = !richText(doc).trim();
  return (
    <div className="space-y-2">
      {editor && <RichToolbar editor={editor} />}
      <div className="min-h-28 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-within:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
        <RichEditorBox doc={initial} onChange={setDoc} onDone={onCancel} onReady={setEditor} />
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button type="button" disabled={busy || empty} onClick={() => onSave(doc)}>
          {t("learn.notes.save")}
        </Button>
      </div>
    </div>
  );
}

/** Notes on the lesson being studied; a new note is pinned to the slide or video moment shown when it's started. */
export function LessonNotes({
  courseId,
  learningObjectId,
  where,
}: {
  courseId: string;
  learningObjectId: string;
  where: () => NoteAnchor;
}) {
  const { session } = useAuth();
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const label = useAnchorLabel();
  const [notes, setNotes] = useState<LearnerNote[] | null>(null);
  /** "new" with the place it's for, or the id of the note being edited. */
  const [editing, setEditing] = useState<{ id: string } | { anchor: NoteAnchor; pinned: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!session) return;
    api.courseNotes(session.token, courseId).then(
      (r) => setNotes(r.notes.filter((n) => n.learningObjectId === learningObjectId)),
      (err) => setError(errorText(err)),
    );
  }, [session, courseId, learningObjectId, errorText]);
  useEffect(load, [load]);

  async function save(doc: RichNode) {
    if (!session || !editing) return;
    setBusy(true);
    setError(null);
    try {
      if ("id" in editing) await api.updateNote(session.token, editing.id, doc);
      else await api.createNote(session.token, { learningObjectId, doc, ...(editing.pinned ? editing.anchor : {}) });
      setEditing(null);
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!session || !(await askConfirm(t("learn.notes.deleteConfirm")))) return;
    try {
      await api.deleteNote(session.token, id);
      load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  const newAnchor = editing && !("id" in editing) ? label(editing.anchor) : null;
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">{t("learn.notes.title")}</h2>
          <p className="text-sm text-slate-500">{t("learn.notes.hint")}</p>
        </div>
        {!editing && (
          <Button onClick={() => setEditing({ anchor: where(), pinned: true })}>{t("learn.notes.add")}</Button>
        )}
      </div>
      {editing && !("id" in editing) && (
        <div className="space-y-2">
          {newAnchor && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={editing.pinned}
                onChange={(e) => setEditing({ ...editing, pinned: e.target.checked })}
              />
              {t("learn.notes.pinTo", { place: newAnchor })}
            </label>
          )}
          <NoteEditor initial={EMPTY} busy={busy} onSave={(doc) => void save(doc)} onCancel={() => setEditing(null)} />
        </div>
      )}
      <ErrorText error={error} />
      {notes && notes.length === 0 && !editing && <p className="text-sm text-slate-500">{t("learn.notes.empty")}</p>}
      <ul className="space-y-3">
        {notes?.map((n) => (
          <li key={n.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <div className="mb-1 flex items-center gap-2 text-xs text-slate-500">
              {label(n) && (
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  {label(n)}
                </span>
              )}
              <span>{dateTime(n.updatedAt)}</span>
              {!editing && (
                <span className="ml-auto flex gap-3">
                  <button
                    type="button"
                    className="hover:text-teal-700 hover:underline"
                    onClick={() => setEditing({ id: n.id })}
                  >
                    {t("learn.notes.edit")}
                  </button>
                  <button
                    type="button"
                    className="hover:text-red-600 hover:underline"
                    onClick={() => void remove(n.id)}
                  >
                    {t("learn.notes.delete")}
                  </button>
                </span>
              )}
            </div>
            {editing && "id" in editing && editing.id === n.id ? (
              <NoteEditor
                initial={n.doc}
                busy={busy}
                onSave={(doc) => void save(doc)}
                onCancel={() => setEditing(null)}
              />
            ) : (
              <div className="text-sm break-words">
                <RichText doc={n.doc} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** All my notes in a course, lesson by lesson, each linking back to its slide or moment. */
export function CourseNotes({ courseId }: { courseId: string }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const label = useAnchorLabel();
  const [notes, setNotes] = useState<LearnerNote[]>([]);
  useEffect(() => {
    if (session)
      void api.courseNotes(session.token, courseId).then(
        (r) => setNotes(r.notes),
        () => {},
      );
  }, [session, courseId]);
  if (!notes.length) return null;

  const lessons = notes.reduce<{ id: string; title: string; notes: LearnerNote[] }[]>((acc, n) => {
    const last = acc[acc.length - 1];
    if (last?.id === n.learningObjectId) last.notes.push(n);
    else acc.push({ id: n.learningObjectId, title: n.learningObjectTitle, notes: [n] });
    return acc;
  }, []);
  // Each lesson one folded line with its count; long notes cut short with "More".
  return (
    <Card>
      <h2 className="font-medium">{t("learn.notes.mine", { count: notes.length })}</h2>
      <div className="mt-3 space-y-2">
        {lessons.map((l) => (
          <Fold key={l.id} title={l.title} count={l.notes.length} defaultOpen={lessons.length === 1}>
            <ul className="space-y-2">
              {l.notes.map((n) => (
                <li key={n.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
                    {label(n) && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {label(n)}
                      </span>
                    )}
                    <Link href={noteHref(n)} className="ml-auto text-slate-500 hover:text-teal-700 hover:underline">
                      {t("portal.notes.open")}
                    </Link>
                  </div>
                  <ClampMore className="text-sm break-words">
                    <RichText doc={n.doc} />
                  </ClampMore>
                </li>
              ))}
            </ul>
          </Fold>
        ))}
      </div>
    </Card>
  );
}

/** My notes as Markdown: course, lesson, then each note with its place. */
function notesMarkdown(notes: MyNote[], label: (n: MyNote) => string | null, heading: string): string {
  const lines = [`# ${heading}`];
  let course = "";
  let lesson = "";
  for (const n of notes) {
    if (n.courseId !== course) {
      course = n.courseId;
      lesson = "";
      lines.push("", `## ${n.courseTitle}`);
    }
    if (n.learningObjectId !== lesson) {
      lesson = n.learningObjectId;
      lines.push("", `### ${n.learningObjectTitle}`);
    }
    const place = label(n);
    lines.push("", ...(place ? [`*${place}*`, ""] : []), richText(n.doc).trim());
  }
  return `${lines.join("\n")}\n`;
}

/** Every note I have taken, course by course, to search, open where it was taken or take home as Markdown. */
export function AllNotes() {
  const { session } = useAuth();
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const label = useAnchorLabel();
  const [notes, setNotes] = useState<MyNote[] | null>(null);
  const [query, setQuery] = useState("");
  const [course, setCourse] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Opened from a course ("3 notes"): show that course's notes.
  useEffect(() => setCourse(new URLSearchParams(window.location.search).get("course") ?? ""), []);

  const load = useCallback(() => {
    if (!session) return;
    api.myNotes(session.token).then(
      (r) => setNotes(r.notes),
      (err) => setError(errorText(err)),
    );
  }, [session, errorText]);
  useEffect(load, [load]);

  async function remove(id: string) {
    if (!session || !(await askConfirm(t("learn.notes.deleteConfirm")))) return;
    try {
      await api.deleteNote(session.token, id);
      load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  if (!notes)
    return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  if (notes.length === 0)
    return (
      <Card>
        <p className="text-sm text-slate-500">{t("portal.notes.empty")}</p>
      </Card>
    );

  const courses = [...new Map(notes.map((n) => [n.courseId, n.courseTitle])).entries()];
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = notes.filter((n) => {
    if (course && n.courseId !== course) return false;
    const text = `${richText(n.doc)} ${n.learningObjectTitle} ${n.courseTitle}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const groups = shown.reduce<
    { id: string; title: string; lessons: { id: string; title: string; notes: MyNote[] }[] }[]
  >((acc, n) => {
    let c = acc[acc.length - 1];
    if (c?.id !== n.courseId) acc.push((c = { id: n.courseId, title: n.courseTitle, lessons: [] }));
    const l = c.lessons[c.lessons.length - 1];
    if (l?.id === n.learningObjectId) l.notes.push(n);
    else c.lessons.push({ id: n.learningObjectId, title: n.learningObjectTitle, notes: [n] });
    return acc;
  }, []);

  function download() {
    const blob = new Blob([notesMarkdown(shown, label, t("portal.notes.title"))], {
      type: "text/markdown;charset=utf-8",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${t("portal.notes.fileName")}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-48 flex-1">
          <span className="sr-only">{t("portal.notes.search")}</span>
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("portal.notes.search")}
          />
        </label>
        {courses.length > 1 && (
          <label className="w-full sm:w-64">
            <span className="sr-only">{t("portal.notes.course")}</span>
            <Select value={course} onChange={(e) => setCourse(e.target.value)}>
              <option value="">{t("portal.notes.allCourses")}</option>
              {courses.map(([id, title]) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
            </Select>
          </label>
        )}
        <Button variant="secondary" disabled={!shown.length} onClick={download}>
          {t("portal.notes.export")}
        </Button>
      </div>
      <ErrorText error={error} />
      <p className="text-sm text-slate-500">{t("portal.notes.count", { count: shown.length })}</p>
      {/* One folded line per course; open when it is the only one or a search narrows it down. */}
      <div className="space-y-2">
        {groups.map((c) => (
          <Fold
            key={c.id}
            title={c.title}
            meta={t("portal.notes.count", { count: c.lessons.reduce((n, l) => n + l.notes.length, 0) })}
            defaultOpen={groups.length === 1}
            open={query.trim() || course ? true : undefined}
          >
            {c.lessons.map((l) => (
              <section key={l.id}>
                <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">{l.title}</h3>
                <ul className="mt-2 space-y-2">
                  {l.notes.map((n) => (
                    <li key={n.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        {label(n) && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {label(n)}
                          </span>
                        )}
                        <span>{dateTime(n.updatedAt)}</span>
                        <span className="ml-auto flex gap-3">
                          <Link href={noteHref(n)} className="hover:text-teal-700 hover:underline">
                            {t("portal.notes.open")}
                          </Link>
                          <button
                            type="button"
                            className="hover:text-red-600 hover:underline"
                            onClick={() => void remove(n.id)}
                          >
                            {t("learn.notes.delete")}
                          </button>
                        </span>
                      </div>
                      <ClampMore className="text-sm break-words">
                        <RichText doc={n.doc} />
                      </ClampMore>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </Fold>
        ))}
      </div>
    </div>
  );
}
