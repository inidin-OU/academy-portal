"use client";

import { useState, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { Rich, splitSentences } from "@/components/rich-line";

/**
 * Setup steps that read well (instead of a dense numbered paragraph list): each step its own row with
 * its number, the first sentence as the step, the rest a quieter line under it, click paths with clear
 * separators ("Entra ID → App registrations" shows its parts), labels in quotation marks in bold, and the
 * values to copy on their own line with a copy button.
 */
export interface Step {
  /** A short name of the step, in bold above its text ("Account", "Key"). */
  label?: string;
  /** The step's text, as written: "Open X → Y, then set …". */
  text: string;
  /** Values to enter elsewhere, each copyable; empty ones are left out. */
  values?: (string | null | undefined)[];
  /** Anything else under the step: a button, a field, a note. */
  extra?: ReactNode;
}

export function CopyLine({ value }: { value: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <span className="mt-2 flex max-w-2xl min-w-0 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 py-1 pr-1 pl-3 dark:border-slate-700 dark:bg-slate-800/60">
      <code className="min-w-0 flex-1 text-xs break-all whitespace-pre-wrap text-slate-800 dark:text-slate-100">
        {value}
      </code>
      <button
        type="button"
        className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-brand-600 hover:bg-white dark:text-sky-300 dark:hover:bg-slate-700"
        onClick={() => {
          void navigator.clipboard?.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? t("common.copied") : t("common.copy")}
      </button>
    </span>
  );
}

export function Steps({
  steps,
  title,
  className = "",
}: {
  steps: (Step | false | null | undefined)[];
  title?: string;
  className?: string;
}) {
  const shown = steps.filter((s): s is Step => !!s);
  return (
    <div className={className}>
      {title && (
        <p className="mb-2 text-xs font-semibold tracking-wide text-teal-700 uppercase dark:text-teal-400">{title}</p>
      )}
      <ol className="space-y-0 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
        {shown.map((s, i) => {
          const [lead, rest] = splitSentences(s.text);
          return (
            <li
              key={i}
              className="flex gap-3 border-t border-slate-200 bg-white p-3 first:border-t-0 sm:gap-4 sm:p-4 dark:border-slate-700 dark:bg-slate-900"
            >
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-teal-50 text-sm font-semibold text-teal-700 ring-1 ring-teal-200 dark:bg-teal-950 dark:text-teal-300 dark:ring-teal-800">
                {i + 1}
              </span>
              <div className="min-w-0 flex-1 pt-0.5 text-sm leading-relaxed">
                {s.label && <p className="font-semibold text-slate-900 dark:text-slate-100">{s.label}</p>}
                {lead && (
                  <p className="text-slate-800 dark:text-slate-100">
                    <Rich text={lead} />
                  </p>
                )}
                {rest && (
                  <p className="mt-1 text-slate-500 dark:text-slate-400">
                    <Rich text={rest} />
                  </p>
                )}
                {s.values
                  ?.filter((v): v is string => !!v)
                  .map((v) => (
                    <CopyLine key={v} value={v} />
                  ))}
                {s.extra && <div className="mt-2">{s.extra}</div>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/**
 * A long explanation as short lines instead of one block: each sentence its own line, the first one
 * as the lead. For hints of several sentences under a field or a choice.
 */
export function Explain({ text, className = "" }: { text: string; className?: string }) {
  const sentences: string[] = [];
  let rest = text.trim();
  while (rest) {
    const [lead, more] = splitSentences(rest);
    sentences.push(lead);
    rest = more;
  }
  if (sentences.length < 3) {
    return (
      <p className={`text-sm text-slate-600 dark:text-slate-300 ${className}`}>
        <Rich text={text} />
      </p>
    );
  }
  return (
    <ul className={`space-y-1.5 text-sm text-slate-600 dark:text-slate-300 ${className}`}>
      {sentences.map((s, i) => (
        <li key={i} className="flex gap-2">
          <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-teal-500" />
          <span>
            <Rich text={s} />
          </span>
        </li>
      ))}
    </ul>
  );
}
