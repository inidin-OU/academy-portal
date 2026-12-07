"use client";

import { useId, useState, type FormEvent } from "react";
import type { MascotTranslateResponse } from "@academy/contracts";
import { Badge, Button, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
import { ApiRequestError } from "@/lib/api-base";
import { useI18n } from "@/lib/i18n";
import {
  applyTranslations,
  changeReference,
  counts,
  editRow,
  initialState,
  statusOf,
  toSave,
  translationPlan,
  type Language,
  type Status,
  type TextOrigin,
  type TextsState,
} from "@/lib/texts-per-language";
import { useErrorText } from "@/lib/use-error-text";

const K = "mascot.texts";

interface Props {
  /** Every language, the platform's first (lib/texts-per-language.ts languageList). */
  languages: Language[];
  texts: Record<string, string>;
  origin: TextOrigin | null | undefined;
  /** The reference when none is saved: the person's portal language. */
  preferred: string;
  max: number;
  multiline: boolean;
  /** Languages that must have a text (alt texts: English). */
  required?: string[];
  readOnly: boolean;
  /** Null: no DeepL here (the organisation hasn't connected it); the list works by hand. */
  translate: ((from: string, text: string, to: string[]) => Promise<MascotTranslateResponse>) | null;
  busy: boolean;
  save: (texts: Record<string, string>, origin: TextOrigin) => void;
  saveLabel: string;
  cancel?: () => void;
  hint?: string;
}

/** Languages translated per request: the progress moves, and one request stays short. */
const PER_REQUEST = 3;
const TONE: Record<Exclude<Status, "reference">, "slate" | "green" | "amber" | "brand"> = {
  deepl: "brand",
  hand: "green",
  empty: "slate",
  outdated: "amber",
};

/**
 * Texts per language (ADR 0376), the console's copy kept in step: the reference language the person
 * picks, its text, "Translate with DeepL" for the others, and the other languages as a collapsed
 * list with each one's status; a row opens to show and edit its text. A text written by hand is
 * replaced only when the person chooses so.
 */
export function TextsPerLanguage(p: Props) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const id = useId();
  const [state, setState] = useState<TextsState>(() => initialState(p.texts, p.origin, p.languages, p.preferred));
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [asking, setAsking] = useState<{ safe: string[]; hand: string[] } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{
    filled: number;
    failed: { language: string; message: string }[];
    unsupported: string[];
  } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const name = (code: string) => p.languages.find((l) => l.code === code)?.name ?? code;
  const names = (codes: string[]) => codes.map(name).join(", ");
  const reference = state.reference;
  const referenceText = state.rows[reference]?.text ?? "";
  const others = p.languages.filter((l) => l.code !== reference);
  const locked = p.readOnly || p.busy || !!progress;

  const toggle = (code: string) =>
    setOpen((o) => {
      const next = new Set(o);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });

  function start() {
    setProblem(null);
    setResult(null);
    if (!referenceText.trim()) return setProblem(t(`${K}.emptyReference`));
    const plan = translationPlan(state, p.languages);
    if (plan.hand.length) return setAsking({ safe: plan.safe, hand: plan.hand });
    void run(plan.safe);
  }

  async function run(targets: string[]) {
    setAsking(null);
    const unsupported = translationPlan(state, p.languages).unsupported;
    if (!p.translate || !targets.length) return setResult({ filled: 0, failed: [], unsupported });
    const from = reference;
    const text = referenceText;
    const failed: { language: string; message: string }[] = [];
    let filled = 0;
    setProgress({ done: 0, total: targets.length });
    try {
      for (let i = 0; i < targets.length; i += PER_REQUEST) {
        const chunk = targets.slice(i, i + PER_REQUEST);
        try {
          const r = await p.translate(from, text, chunk);
          filled += Object.keys(r.texts).length;
          failed.push(...r.failed);
          unsupported.push(...r.skipped.map((s) => s.language).filter((l) => !unsupported.includes(l)));
          setState((s) => applyTranslations(s, r.texts, text));
        } catch (err) {
          const message = errorText(err);
          // Without DeepL, with a refused text or too many requests, the rest would fail the same way.
          if (err instanceof ApiRequestError && [400, 403, 409, 429].includes(err.status)) {
            failed.push(...targets.slice(i).map((language) => ({ language, message })));
            break;
          }
          failed.push(...chunk.map((language) => ({ language, message })));
        }
        setProgress({ done: Math.min(targets.length, i + PER_REQUEST), total: targets.length });
      }
    } finally {
      setProgress(null);
      setResult({ filled, failed, unsupported });
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const { texts, origin } = toSave(state);
    p.save(texts, origin);
  }

  const c = counts(state, p.languages);
  const control = (code: string, value: string, label?: string) => {
    const common = {
      lang: code,
      value,
      maxLength: p.max,
      disabled: locked,
      required: p.required?.includes(code),
      ...(label ? { "aria-label": label } : {}),
    };
    return p.multiline ? (
      <Textarea rows={4} {...common} onChange={(e) => setState((s) => editRow(s, code, e.target.value))} />
    ) : (
      <Input {...common} onChange={(e) => setState((s) => editRow(s, code, e.target.value))} />
    );
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-[16rem_1fr]">
        <Field label={t(`${K}.reference`)} hint={t(`${K}.referenceHint`)}>
          <Select
            value={reference}
            disabled={locked}
            onChange={(e) => {
              setState((s) => changeReference(s, e.target.value));
              setResult(null);
              setAsking(null);
            }}
          >
            {p.languages.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={t(`${K}.referenceText`, { language: name(reference) })}
          hint={`${t(`${K}.characters`, { count: referenceText.length, max: p.max })}${p.hint ? ` · ${p.hint}` : ""}`}
        >
          {control(reference, referenceText)}
        </Field>
      </div>

      {!p.readOnly && (
        <div className="space-y-2 text-sm">
          {p.translate ? (
            <Button type="button" variant="secondary" disabled={locked} onClick={start}>
              {t(`${K}.translate`)}
            </Button>
          ) : (
            <p className="text-xs text-slate-500">{t(`${K}.noDeepl`)}</p>
          )}
          {asking && (
            <div
              role="group"
              aria-labelledby={`${id}-ask`}
              className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
            >
              <p id={`${id}-ask`} className="font-medium">
                {t(`${K}.handTitle`, { count: asking.hand.length })}
              </p>
              <p className="text-xs">{t(`${K}.handHint`, { languages: names(asking.hand) })}</p>
              <span className="flex flex-wrap gap-2">
                <Button type="button" onClick={() => void run(asking.safe)}>
                  {t(`${K}.onlySafe`, { count: asking.safe.length })}
                </Button>
                <Button type="button" variant="secondary" onClick={() => void run([...asking.safe, ...asking.hand])}>
                  {t(`${K}.all`, { count: asking.safe.length + asking.hand.length })}
                </Button>
                <Button type="button" variant="ghost" onClick={() => setAsking(null)}>
                  {t(`${K}.cancel`)}
                </Button>
              </span>
            </div>
          )}
          <div aria-live="polite" className="space-y-1">
            {progress && (
              <>
                <p>{t(`${K}.translating`, { done: progress.done, total: progress.total })}</p>
                <progress className="w-full" max={progress.total} value={progress.done} />
              </>
            )}
            {result && (
              <p className="text-teal-700 dark:text-teal-300">{t(`${K}.translated`, { count: result.filled })}</p>
            )}
            {result && result.unsupported.length > 0 && (
              <p className="text-slate-600 dark:text-slate-400">
                {t(`${K}.unsupported`, { languages: names(result.unsupported) })}
              </p>
            )}
            {result && result.failed.length > 0 && (
              <div className="text-red-700 dark:text-red-300">
                <p className="font-medium">{t(`${K}.failed`)}</p>
                <ul className="list-disc pl-5">
                  {result.failed.map((f) => (
                    <li key={f.language}>
                      {name(f.language)}: {f.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <ErrorText error={problem} />
        </div>
      )}

      <div className="space-y-1">
        <h3 className="text-sm font-medium">{t(`${K}.others`, { count: others.length })}</h3>
        <p className="text-xs text-slate-500">{t(`${K}.summary`, c)}</p>
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
          {others.map((l) => {
            const status = statusOf(state, l.code) as Exclude<Status, "reference">;
            const row = state.rows[l.code]!;
            const expanded = open.has(l.code);
            const panel = `${id}-${l.code}`;
            return (
              <li key={l.code} data-language={l.code} data-status={status}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-500 dark:hover:bg-slate-800"
                  aria-expanded={expanded}
                  aria-controls={panel}
                  onClick={() => toggle(l.code)}
                >
                  <span className="flex items-center gap-2">
                    <span aria-hidden="true" className="text-slate-400">
                      {expanded ? "▾" : "▸"}
                    </span>
                    <span className="font-medium">{l.name}</span>
                    {p.required?.includes(l.code) && (
                      <span className="text-xs text-slate-500">({t(`${K}.required`)})</span>
                    )}
                  </span>
                  <Badge tone={TONE[status]}>{t(`${K}.status.${status}`)}</Badge>
                </button>
                {expanded && (
                  <div id={panel} className="space-y-1 px-3 pb-3">
                    {control(l.code, row.text, l.name)}
                    <span className="block text-xs text-slate-500">
                      {t(`${K}.characters`, { count: row.text.length, max: p.max })}
                      {!l.deepl ? ` · ${t(`${K}.byHandOnly`)}` : ""}
                    </span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {!p.readOnly && (
        <span className="flex gap-2">
          <Button type="submit" disabled={locked}>
            {p.saveLabel}
          </Button>
          {p.cancel && (
            <Button type="button" variant="ghost" onClick={p.cancel}>
              {t(`${K}.cancel`)}
            </Button>
          )}
        </span>
      )}
    </form>
  );
}
