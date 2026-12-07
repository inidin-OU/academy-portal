"use client";

/** The language trainer's languages, its pickers, a session's kinds and the evidence switch. */

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { type MyLanguagesView, type PracticeSessionView, type SkillLevel } from "@academy/contracts";
import { ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { LanguageFlag } from "../language-flag";

/** Everyday situations to start from; the person can change any field. */
export const SITUATIONS = ["cafe", "hotel", "doctor", "directions", "phone"] as const;

/** Languages people learn most; any other can be added by its code later. */
export const LANGUAGES = [
  "en",
  "fr",
  "es",
  "it",
  "de",
  "pt",
  "nl",
  "pl",
  "sv",
  "da",
  "no",
  "fi",
  "cs",
  "ro",
  "hu",
  "el",
  "tr",
  "ru",
  "uk",
  "ar",
  "zh",
  "ja",
  "ko",
];

/** A language's name in the portal language (Intl), its code otherwise. */
export function useLanguageName() {
  const { locale } = useI18n();
  return useCallback(
    (code: string) => {
      try {
        return new Intl.DisplayNames([locale], { type: "language" }).of(code) ?? code;
      } catch {
        return code;
      }
    },
    [locale],
  );
}

export function useLevelName() {
  const { t } = useI18n();
  return (l: SkillLevel) =>
    l === "unknown" ? t("trainer.levels.unknown") : l === "pre_a1" ? t("trainer.levels.preA1") : l;
}

/**
 * Choosing a language with its flag before its name (a plain select can't show pictures): a button
 * that opens a list; arrow keys move through it, Escape closes it.
 */
export function LanguagePicker({
  value,
  options,
  onChange,
  name,
  placeholder,
}: {
  value: string;
  options: string[];
  onChange: (code: string) => void;
  name: (code: string) => string;
  placeholder: string;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const focusOption = (at: number) => {
    const all = [...(box.current?.querySelectorAll<HTMLButtonElement>("[role=option]") ?? [])];
    all[Math.max(0, Math.min(all.length - 1, at))]?.focus();
  };
  const onListKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      focusOption(i + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      focusOption(i - 1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      box.current?.querySelector<HTMLButtonElement>("[aria-haspopup]")?.focus();
    }
  };
  const sorted = [...options].sort((a, b) => name(a).localeCompare(name(b)));
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            requestAnimationFrame(() => focusOption(Math.max(0, sorted.indexOf(value))));
          }
        }}
        className="flex w-full items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-sm shadow-sm focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-100 dark:border-slate-700 dark:bg-slate-900 dark:focus:ring-brand-700"
        data-testid="trainer-language-picker"
      >
        {value ? <LanguageFlag code={value} /> : null}
        <span className={value ? "" : "text-slate-400"}>{value ? name(value) : placeholder}</span>
        <span className="flex-1" />
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          className="size-4 text-slate-500"
          aria-hidden
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <ul
          role="listbox"
          className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          {sorted.map((code, i) => (
            <li key={code}>
              <button
                type="button"
                role="option"
                aria-selected={value === code}
                onClick={() => (onChange(code), setOpen(false))}
                onKeyDown={(e) => onListKey(e, i)}
                className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-slate-100 focus:bg-slate-100 focus:outline-none dark:hover:bg-slate-800 dark:focus:bg-slate-800 ${value === code ? "font-medium" : ""}`}
              >
                <LanguageFlag code={code} />
                {name(code)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A placement starts on its start screen and runs only once I press "Start placement" (ADR 0301). */
export type Session =
  | { language: string; kind: "placement"; started: boolean; conversationId: string | null }
  | { language: string; kind: "practice"; session: PracticeSessionView };

/**
 * My own switch "Record learning evidence" (ADR 0301): off until I switch it on. It records only
 * where my organisation switched learning evidence on and while I don't object to profiling.
 */
export function EvidenceSwitch({
  token,
  evidence,
  onChange,
}: {
  token: string;
  evidence: MyLanguagesView["evidence"];
  onChange: (e: MyLanguagesView["evidence"]) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (evidence.blocked === "other") return null;
  return (
    <section
      className="space-y-1 rounded-lg border border-slate-200 p-3 dark:border-slate-700"
      data-testid="trainer-evidence"
    >
      <h3 className="font-semibold">{t("trainer.evidence.title")}</h3>
      {evidence.available ? (
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={evidence.recording}
            disabled={busy}
            data-testid="trainer-evidence-switch"
            onChange={(e) => {
              const recording = e.target.checked;
              setBusy(true);
              setError(null);
              void api
                .setEvidenceRecording(token, recording)
                .then(onChange, (err) => setError(errorText(err)))
                .finally(() => setBusy(false));
            }}
          />
          <span>
            <span className="font-medium">{t("trainer.evidence.switch")}</span>
            <span className="block text-slate-500">{t("trainer.evidence.hint")}</span>
          </span>
        </label>
      ) : (
        <p className="text-slate-500">
          {t(evidence.blocked === "organisation" ? "trainer.evidence.organisationOff" : "trainer.evidence.rightsOff")}
        </p>
      )}
      <ErrorText error={error} />
    </section>
  );
}
