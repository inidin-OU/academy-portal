"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { topics, type MentoringEvent, type MentoringLibraryKind } from "@academy/contracts";
import { useAuth } from "@/lib/auth";
import { useTopic } from "@/lib/realtime";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { ErrorText, Input } from "@/components/ui";
import { Icon } from "@/components/live-room/shell";

export type SaveState = "saved" | "dirty" | "saving" | "error";

/**
 * Saves a board a moment after each change and once more when leaving; closing the tab asks first.
 * `onRemote` runs when the other person saved this board while nothing here is waiting to be saved.
 */
export function useAutosave<T>(save: (value: T) => Promise<unknown>, delay: number) {
  const errorText = useErrorText();
  const [state, setState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const value = useRef<T | null>(null);
  const version = useRef(0);
  const saveRef = useRef(save);
  saveRef.current = save;

  const flush = useCallback(async () => {
    if (value.current === null) return;
    const v = version.current;
    setState("saving");
    try {
      await saveRef.current(value.current);
      setState(version.current === v ? "saved" : "dirty");
      setError(null);
    } catch (e) {
      setState("error");
      setError(errorText(e));
    }
  }, [errorText]);

  const change = useCallback((next: T) => {
    value.current = next;
    version.current++;
    setState("dirty");
  }, []);

  useEffect(() => {
    if (state !== "dirty") return;
    const timer = setTimeout(() => void flush(), delay);
    return () => clearTimeout(timer);
  }, [state, flush, delay]);

  const pending = useRef(false);
  pending.current = state === "dirty" || state === "error";
  useEffect(() => () => void (pending.current && flush()), [flush]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (state === "dirty" || state === "saving") e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state]);

  return { state, error, setError, change, idle: state === "saved" };
}

/** Tells when the other one of the two changed this item (for a reload while idle here). */
export function useRemoteChange(workspaceId: string, kind: MentoringLibraryKind, id: string, on: () => void) {
  const { session } = useAuth();
  useTopic(session ? topics.user(session.user.tenantId, session.user.id) : null, (d) => {
    const e = d as MentoringEvent;
    if (
      e.kind === "mentoring.library" &&
      e.workspaceId === workspaceId &&
      e.changed?.kind === kind &&
      e.changed.id === id &&
      e.changed.by !== session?.user.id
    )
      on();
  });
}

/** The editor pages of a workspace: back to it, the title (renamable), the save state, then the editor. */
export function EditorFrame({
  workspaceId,
  title,
  onRename,
  status,
  readOnly,
  error,
  children,
}: {
  workspaceId: string;
  title: string;
  onRename?: (title: string) => void;
  status?: SaveState;
  readOnly: boolean;
  error: string | null;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(title);
  useEffect(() => setDraft(title), [title]);
  return (
    <div className="space-y-3">
      <Link
        href={`/mentoring/${workspaceId}`}
        className="text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white"
      >
        ← {t("mentoring.library.back")}
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        {onRename && !readOnly ? (
          <Input
            aria-label={t("mentoring.library.rename")}
            maxLength={200}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => (draft.trim() && draft.trim() !== title ? onRename(draft.trim()) : setDraft(title))}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            className="max-w-xl text-lg font-semibold"
          />
        ) : (
          <h1 className="text-lg font-semibold break-words">{title}</h1>
        )}
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#eef3fa] px-2.5 py-1 text-xs text-[#3d4f6b]">
          <Icon name="lock" className="size-3.5" />
          {t("mentoring.workspace.private")}
        </span>
        {readOnly ? (
          <span className="text-xs text-slate-500">{t("mentoring.library.readOnly")}</span>
        ) : (
          status && (
            <span className="text-xs text-slate-500" role="status">
              {status === "saved"
                ? t("whiteboard.editor.saved")
                : status === "saving"
                  ? t("whiteboard.editor.saving")
                  : status === "error"
                    ? t("whiteboard.editor.failed")
                    : t("whiteboard.editor.unsaved")}
            </span>
          )
        )}
      </div>
      <ErrorText error={error} />
      {children}
    </div>
  );
}
