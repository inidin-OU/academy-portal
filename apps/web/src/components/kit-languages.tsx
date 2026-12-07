"use client";

import { useCallback, useEffect, useState } from "react";
import type { KitTopicView, KitTranslationLanguageView, KitTranslationsView } from "@academy/contracts";
import { askConfirm } from "@/components/dialogs";
import { Badge, Button, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { languageLabel, useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * A topic in other languages (ADR 0241): for each language in use, how many approved blocks are
 * translated from the newest original, wait for a person, are out of date or missing, the same for
 * the topic's own texts, and what translating the rest would cost about. A translation job sends
 * only what is missing or out of date to DeepL; a model checks the sense. A language course's
 * explanations are written anew by a model instead, the language taught kept (ADR 0256).
 */

const euro = (eur: number) => eur.toLocaleString(undefined, { style: "currency", currency: "EUR" });
/** The job's cap: twice the estimate, at least 1 €, at most what a request may ask. */
const capFor = (eur: number) => Math.min(50, Math.max(1, Math.ceil(eur * 2)));

export function KitLanguagesSection({
  token,
  topic,
  canWrite,
  refresh,
  onStarted,
}: {
  token: string;
  topic: KitTopicView;
  canWrite: boolean;
  refresh: string;
  onStarted: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [view, setView] = useState<KitTranslationsView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.topicKits.translations(token, topic.id).then(setView, (e) => setError(errorText(e)));
    // errorText is recreated each render.
  }, [token, topic.id, errorText]);
  // Again whenever the topic's jobs change: a translation job moves the numbers.
  useEffect(load, [load, refresh]);

  if (!view)
    return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-500">{t("common.loading")}</p>;

  async function translate(l: KitTranslationLanguageView) {
    const cap = capFor(l.estimate.eur);
    if (
      !(await askConfirm(
        t("kits.translations.confirm", {
          language: languageLabel(l.language),
          eur: euro(l.estimate.eur),
          cap: euro(cap),
        }),
      ))
    )
      return;
    setBusy(l.language);
    setError(null);
    try {
      await api.topicKits.translate(token, topic.id, { language: l.language, costCap: cap });
      onStarted();
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600 dark:text-slate-400">
        {view.via === "model" && topic.targetLanguage
          ? t("kits.translations.introLanguage", {
              language: languageLabel(view.language),
              taught: languageLabel(topic.targetLanguage.slice(0, 2)),
            })
          : t("kits.translations.intro", { language: languageLabel(view.language) })}
      </p>
      {view.via === "deepl" && !view.deepl && (
        <p className="text-sm text-amber-700 dark:text-amber-400">{t("kits.translations.noDeepl")}</p>
      )}
      {view.translatable === 0 && <p className="text-sm text-slate-500">{t("kits.translations.nothing")}</p>}
      <ErrorText error={error} />
      <ul className="divide-y divide-slate-200 dark:divide-slate-800" data-testid="kit-languages">
        {view.languages.map((l) => {
          const total = l.blocks.current + l.blocks.draft + l.blocks.stale + l.blocks.missing;
          const texts = l.texts.current + l.texts.stale + l.texts.missing;
          const done = l.estimate.chars === 0;
          return (
            <li key={l.language} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <span className="w-28 font-medium">{languageLabel(l.language)}</span>
              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-sm">
                <span>{t("kits.translations.blocks", { current: l.blocks.current, total })}</span>
                {l.blocks.draft > 0 && (
                  <Badge tone="amber">{t("kits.translations.draft", { count: l.blocks.draft })}</Badge>
                )}
                {l.blocks.stale > 0 && (
                  <Badge tone="amber">{t("kits.translations.stale", { count: l.blocks.stale })}</Badge>
                )}
                <span className="text-slate-500">
                  {t("kits.translations.texts", { current: l.texts.current, total: texts })}
                </span>
                {l.running && <Badge tone="brand">{t("kits.translations.running")}</Badge>}
                {!l.running && done && total > 0 && <Badge tone="green">{t("kits.translations.upToDate")}</Badge>}
              </span>
              {!done && (
                <span className="text-sm text-slate-500">
                  {t("kits.translations.estimate", {
                    chars: l.estimate.chars.toLocaleString(),
                    eur: euro(l.estimate.eur),
                  })}
                </span>
              )}
              {canWrite && !done && !l.running && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={(view.via === "deepl" && !view.deepl) || view.translatable === 0 || busy !== null}
                  onClick={() => translate(l)}
                >
                  {busy === l.language ? t("common.loading") : t("kits.translations.translate")}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
