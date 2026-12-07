"use client";

import { useState } from "react";
import { memoryKinds, type CompanionMemory, type MemoryKind } from "@academy/contracts";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { MascotStill } from "@/components/mascot";
import { Button, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

type Draft = { id: string | null; kind: MemoryKind; text: string };

/** The window that adds a note or changes one: its kind and its text. */
function NoteDialog({
  token,
  draft,
  onClose,
  onSaved,
}: {
  token: string;
  draft: Draft;
  onClose: () => void;
  onSaved: (memory: CompanionMemory) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [kind, setKind] = useState(draft.kind);
  const [text, setText] = useState(draft.text);
  const [error, setError] = useState<string | null>(null);
  return (
    <FormDialog
      open
      onClose={onClose}
      testId="memory-note-dialog"
      size="sm"
      title={draft.id ? t("mentor.memory.edit") : t("mentor.memory.add")}
      submitLabel={draft.id ? t("mentor.memory.save") : t("mentor.memory.add")}
      submitDisabled={text.trim().length < 2}
      error={error}
      dirty={kind !== draft.kind || text !== draft.text}
      onSubmit={async () => {
        setError(null);
        try {
          const body = { kind, text: text.trim() };
          const { memory } = draft.id
            ? await api.updateCompanionMemory(token, draft.id, body)
            : await api.addCompanionMemory(token, body);
          onSaved(memory);
        } catch (e) {
          setError(errorText(e));
          return false;
        }
      }}
    >
      <Field label={t("mentor.memory.kind")}>
        <Select value={kind} onChange={(e) => setKind(e.target.value as MemoryKind)}>
          {memoryKinds.map((k) => (
            <option key={k} value={k}>
              {t(`mentor.memory.kinds.${k}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("mentor.memory.text")}>
        <Input
          placeholder={t("mentor.memory.addPlaceholder")}
          value={text}
          maxLength={500}
          onChange={(e) => setText(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
}

/**
 * The notes the companion keeps (ADR 0139), one row each; "Add a note" and "Edit" open a window
 * (no forms in the page).
 */
export function MemoryNotes({
  token,
  memories,
  onChange,
  onRemove,
}: {
  token: string;
  memories: CompanionMemory[];
  onChange: (memories: CompanionMemory[]) => void;
  onRemove: (m: CompanionMemory) => void;
}) {
  const { t, date } = useI18n();
  const dialog = useDialog<Draft>();
  const saved = (memory: CompanionMemory) =>
    onChange(
      memories.some((m) => m.id === memory.id)
        ? memories.map((m) => (m.id === memory.id ? memory : m))
        : [memory, ...memories],
    );
  return (
    <section className="space-y-3">
      <div className="flex justify-end">
        <Button onClick={() => dialog.show({ id: null, kind: "goal", text: "" })} data-testid="memory-add">
          {t("mentor.memory.add")}
        </Button>
      </div>
      {memories.length === 0 ? (
        <p className="flex items-center gap-3 text-sm text-slate-500">
          <MascotStill slot="pose.empty-box" size={48} />
          {t("mentor.memory.empty")}
        </p>
      ) : (
        <ul
          className="divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800"
          data-testid="memory-list"
        >
          {memories.map((m) => (
            <li key={m.id} className="flex items-start justify-between gap-3 p-3 text-sm">
              <div className="min-w-0">
                <span className="mr-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {t(`mentor.memory.kinds.${m.kind}`)}
                </span>
                <span className="break-words">{m.text}</span>
                <span className="block text-xs text-slate-400">
                  {m.source === "manual" ? t("mentor.memory.byYou") : t("mentor.memory.fromConversation")} ·{" "}
                  {date(m.updatedAt)}
                </span>
              </div>
              <div className="flex shrink-0 gap-2 text-xs">
                <button
                  type="button"
                  className="text-brand-700 hover:underline dark:text-brand-100"
                  onClick={() => dialog.show({ id: m.id, kind: m.kind, text: m.text })}
                >
                  {t("mentor.memory.edit")}
                </button>
                <button
                  type="button"
                  className="text-red-700 hover:underline dark:text-red-400"
                  onClick={() => onRemove(m)}
                >
                  {t("mentor.memory.delete")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {dialog.value && (
        <NoteDialog
          key={dialog.value.id ?? "new"}
          token={token}
          draft={dialog.value}
          onClose={dialog.hide}
          onSaved={saved}
        />
      )}
    </section>
  );
}
