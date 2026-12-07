"use client";

/** A live session's own notes, saved as one types. */

import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import type { RichNode } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { useAction } from "./live-actions";
import { RichEditorBox, RichToolbar } from "./presentations/rich-editor";
import { ErrorText } from "./ui";
import type { Api } from "./live-talk-panels";

export const SAVE_NOTES_AFTER_MS = 1200;
export const EMPTY_DOC: RichNode = { type: "doc", content: [{ type: "paragraph" }] };

/** My own notes in the session: one page, saved as I type, only for me (also after the end). */
export function NotesPanel({ actions }: { actions: Api }) {
  const { t, time } = useI18n();
  const { error, run } = useAction();
  const [initial, setInitial] = useState<RichNode | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [saved, setSaved] = useState<"saved" | "saving" | "dirty" | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const pending = useRef<RichNode | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    void run(async () => {
      const { note } = await actions.notes();
      setInitial(note?.doc ?? EMPTY_DOC);
      setSavedAt(note?.updatedAt ?? null);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loads my notes once as the panel opens; reloading when run or actions are rebuilt would reset the editor and lose what I typed
  }, []);

  const save = () => {
    timer.current = null;
    const doc = pending.current;
    pending.current = null;
    if (!doc) return;
    setSaved("saving");
    void run(async () => {
      const { note } = await actions.saveNotes({ doc });
      setSavedAt(note.updatedAt);
      setSaved(pending.current ? "dirty" : "saved");
    });
  };
  // What is still unsaved goes out when the panel closes, with the latest actions (session), not the first render's.
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      saveRef.current();
    },
    [],
  );

  if (!initial) return <p className="p-3 text-sm text-slate-500">{t("common.loading")}</p>;
  return (
    <div className="flex h-full flex-col gap-2 p-3">
      <p className="text-xs text-slate-500">{t("live.notes.hint")}</p>
      {editor && <RichToolbar editor={editor} />}
      <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-within:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
        <RichEditorBox
          doc={initial}
          onChange={(doc) => {
            pending.current = doc;
            setSaved("dirty");
            timer.current ??= setTimeout(save, SAVE_NOTES_AFTER_MS);
          }}
          onDone={() => editor?.commands.blur()}
          onReady={setEditor}
        />
      </div>
      <ErrorText error={error} />
      <p className="text-xs text-slate-500" role="status">
        {saved === "saving" || saved === "dirty"
          ? t("live.notes.saving")
          : savedAt
            ? t("live.notes.savedAt", { when: time(savedAt) })
            : t("live.notes.empty")}
      </p>
    </div>
  );
}
