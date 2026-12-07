"use client";
/**
 * The platform's standard material list as a part of the organisation's catalog page: pick a language, filter,
 * tick and take. Its own part because it loads and holds its own list and choice.
 */
import { useEffect, useMemo, useState } from "react";
import {
  textLocales,
  materialCategories,
  type TextLocale,
  type MaterialCategory,
  type StandardMaterialView,
} from "@academy/contracts";
import { Badge, Button, Card, ErrorText, Field, Input, Select } from "@/components/ui";
import { MaterialThumb } from "@/components/material-shop";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * The platform's standard list (ADR 0199), in a language the administrator picks: search it, tick
 * things and take them, or take everything shown. Things the catalog has already are marked.
 */
export function StandardList({
  token,
  refresh,
  busy,
  take,
}: {
  token: string;
  refresh: number;
  busy: boolean;
  take: (lang: TextLocale, ids: string[]) => Promise<boolean>;
}) {
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [lang, setLang] = useState<TextLocale>(locale),
    [only, setOnly] = useState<MaterialCategory | "">(""),
    [query, setQuery] = useState("");
  const [entries, setEntries] = useState<StandardMaterialView[] | null>(null),
    [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set()),
    [taken, setTaken] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    void api
      .materialCatalog(token)
      .standard(lang)
      .then(
        (r) => {
          if (live) setEntries(r.entries);
        },
        (e) => {
          if (live) setError(errorText(e));
        },
      );
    return () => {
      live = false;
    };
  }, [token, lang, refresh, errorText]);
  const shown = useMemo(() => {
    const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return (entries ?? []).filter(
      (e) => (!only || e.category === only) && words.every((w) => e.name.toLocaleLowerCase().includes(w)),
    );
  }, [entries, only, query]);
  const open = shown.filter((e) => !e.taken);
  const toggle = (id: string) =>
    setChosen((c) => {
      const next = new Set(c);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const takeThese = async (ids: string[]) => {
    setTaken(null);
    if (await take(lang, ids)) {
      setTaken(ids.length);
      setChosen(new Set());
    }
  };
  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-semibold">{t("creative.catalog.standardTitle")}</h2>
        <p className="text-sm text-slate-500">{t("creative.catalog.standardHint", { n: entries?.length ?? 0 })}</p>
      </div>
      <ErrorText error={error} />
      <div className="grid gap-2 sm:grid-cols-[auto_1fr_2fr] sm:items-end">
        <Field label={t("creative.catalog.language")}>
          <Select
            value={lang}
            onChange={(e) => {
              setLang(e.target.value as TextLocale);
              setChosen(new Set());
            }}
          >
            {textLocales.map((l) => (
              <option key={l} value={l}>
                {l.toUpperCase()}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("creative.catalog.category")}>
          <Select value={only} onChange={(e) => setOnly(e.target.value as MaterialCategory | "")}>
            <option value="">{t("creative.catalog.allCategories")}</option>
            {materialCategories.map((c) => (
              <option key={c} value={c}>
                {t(`creative.catalog.categories.${c}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("creative.catalog.search")}>
          <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
        </Field>
      </div>
      <ul className="max-h-[60vh] divide-y divide-slate-100 overflow-auto rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
        {shown.map((e, n) => {
          const heading = !only && (n === 0 || shown[n - 1]!.category !== e.category);
          return (
            <li key={e.id}>
              {heading && (
                <p className="bg-slate-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-800/60">
                  {t(`creative.catalog.categories.${e.category}`)}
                </p>
              )}
              <label
                className={`flex items-center gap-3 px-3 py-1.5 text-sm ${e.taken ? "opacity-60" : "cursor-pointer"}`}
              >
                <input
                  type="checkbox"
                  disabled={e.taken || busy}
                  checked={e.taken || chosen.has(e.id)}
                  onChange={() => toggle(e.id)}
                />
                <MaterialThumb picture={e.picture} size="h-8 w-8" />
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{e.name}</span>
                  {e.unit && <span className="text-slate-500"> · {e.unit}</span>}
                </span>
                {e.taken && <Badge>{t("creative.catalog.taken")}</Badge>}
              </label>
            </li>
          );
        })}
      </ul>
      {!shown.length && entries && <p className="text-sm text-slate-500">{t("creative.catalog.noneFound")}</p>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !chosen.size} onClick={() => void takeThese([...chosen])}>
          {t("creative.catalog.takeChosen", { n: chosen.size })}
        </Button>
        <Button
          variant="secondary"
          disabled={busy || !open.length}
          onClick={() => void takeThese(open.map((e) => e.id))}
        >
          {t("creative.catalog.takeShown", { n: open.length })}
        </Button>
      </div>
      {taken !== null && (
        <p role="status" className="text-sm">
          {t("creative.catalog.imported", { n: taken })}
        </p>
      )}
      <p className="text-xs text-slate-500">{t("creative.catalog.standardKept")}</p>
    </Card>
  );
}
