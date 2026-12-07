"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Button, Input } from "@/components/ui";
import { useReturnFocus } from "@/lib/return-focus";
import { useI18n } from "@/lib/i18n";

/**
 * The site's own questions in place of the browser's window.confirm and window.prompt: they show in
 * the page's design, and the caller awaits the answer. One question at a time; later ones wait.
 */
interface Question {
  id: number;
  message: string;
  /** Asks for a line of text, starting with this value. */
  text?: string;
  confirm?: string;
  /** A heading above the message. */
  title?: string;
  /** Links under the message (a notice's privacy information, say); each opens in a new tab. */
  links?: { href: string; label: string }[];
  /** A short line under the links. */
  note?: string;
  /** A box to tick under the message ("don't ask again", say); what it was when answered goes to `ticked`. */
  check?: string;
  ticked?: (value: boolean) => void;
  /** Where to show it when not in the main page (a floating window, say). */
  container?: HTMLElement;
  answer(value: boolean | string | null): void;
}

export interface AskOptions {
  /** Label of the confirming button; "Confirm" when left out. */
  confirm?: string;
  title?: string;
  links?: { href: string; label: string }[];
  note?: string;
  check?: string;
  container?: HTMLElement;
}

let queue: Question[] = [];
let nextId = 0;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

function ask(
  message: string,
  options: AskOptions,
  text?: string,
  ticked?: (value: boolean) => void,
): Promise<boolean | string | null> {
  return new Promise((resolve) => {
    const question: Question = {
      ...options,
      ticked,
      id: ++nextId,
      message,
      text,
      answer(value) {
        queue = queue.filter((q) => q !== question);
        changed();
        resolve(value);
      },
    };
    queue = [...queue, question];
    changed();
  });
}

/** Asks a yes/no question; true when the person confirms. */
export const askConfirm = (message: string, options: AskOptions = {}) => ask(message, options).then((v) => v === true);

/** Asks a yes/no question with a box to tick (`options.check`): whether the person confirms, and whether the box was ticked. */
export function askConfirmChecked(
  message: string,
  options: AskOptions & { check: string },
): Promise<{ ok: boolean; checked: boolean }> {
  let checked = false;
  return ask(message, options, undefined, (v) => (checked = v)).then((v) => ({ ok: v === true, checked }));
}

/** Asks for a line of text; null when the person cancels. */
export const askText = (message: string, initial = "", options: AskOptions = {}) =>
  ask(message, options, initial).then((v) => (typeof v === "string" ? v : null));

/** Shows the waiting questions; mounted once in the root layout. */
export function DialogHost() {
  const current = useSyncExternalStore(
    subscribe,
    () => queue[0],
    () => undefined,
  );
  if (!current) return null;
  const dialog = <QuestionDialog key={current.id} question={current} />;
  return current.container ? createPortal(dialog, current.container) : dialog;
}

function QuestionDialog({ question }: { question: Question }) {
  const { t } = useI18n();
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(question.text ?? "");
  const [checked, setChecked] = useState(false);
  const asksText = question.text !== undefined;

  // Back to what asked once it is answered (WCAG 2.4.3).
  useReturnFocus(true);
  // showModal puts it above everything, a fullscreen element included, and keeps focus inside.
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const answer = (ok: boolean) => {
    question.ticked?.(ok && checked);
    question.answer(asksText ? (ok ? text : null) : ok);
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={question.title ? `${id}-title` : `${id}-message`}
      aria-describedby={question.title ? `${id}-message` : undefined}
      onCancel={(e) => (e.preventDefault(), answer(false))}
      className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-2xl bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/50 dark:bg-slate-900 dark:text-slate-100"
    >
      <form onSubmit={(e) => (e.preventDefault(), answer(true))} className="space-y-4">
        {question.title && (
          <h2 id={`${id}-title`} className="text-base font-semibold">
            {question.title}
          </h2>
        )}
        <p id={`${id}-message`} className="text-sm whitespace-pre-line text-slate-700 dark:text-slate-200">
          {question.message}
        </p>
        {question.links?.map((l) => (
          <a
            key={l.href + l.label}
            href={l.href}
            target="_blank"
            rel="noopener noreferrer"
            className="block text-sm font-medium text-brand-700 underline dark:text-brand-300"
          >
            {l.label} <span aria-hidden>↗</span>
          </a>
        ))}
        {question.note && <p className="text-sm text-slate-600 dark:text-slate-300">{question.note}</p>}
        {question.check && (
          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              className="size-4"
            />
            {question.check}
          </label>
        )}
        {asksText && (
          <Input autoFocus value={text} onChange={(e) => setText(e.target.value)} aria-labelledby={`${id}-message`} />
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => answer(false)}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" autoFocus={!asksText}>
            {question.confirm ?? t("common.confirm")}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
