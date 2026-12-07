"use client";

/** Which languages the assistants speak on this AI (ADR 0238). */
import { Fold } from "@/components/fold";
import { Explain } from "@/components/steps";
import { type AiSetupPrefix, api } from "@/lib/api";
import { languageLabel, useI18n } from "@/lib/i18n";
import type { AiSetupView, SpeechLanguagesView } from "@academy/contracts";
import { useEffect, useState } from "react";
import { useVendorName } from "./common";

/** Which languages the assistants speak on this AI (ADR 0238): those a provider reading the companion's answers reads; English in the others. */
export function SpeechLanguagesCard({
  token,
  prefix,
  setup,
}: {
  token: string;
  prefix: AiSetupPrefix;
  setup: AiSetupView;
}) {
  const { t } = useI18n();
  const vendorName = useVendorName();
  const [view, setView] = useState<SpeechLanguagesView | null>(null);
  useEffect(() => {
    let live = true;
    api.aiSetup.speechLanguages(token, prefix).then(
      (v) => live && setView(v),
      () => live && setView(null),
    );
    return () => {
      live = false;
    };
  }, [token, prefix, setup]);
  if (!view) return null;
  const reads = view.languages.filter((l) => l.reads).length;
  const meta = view.speech
    ? t("aiSetup.speechLanguages.summary", { reads, count: view.languages.length })
    : t("aiSetup.speechLanguages.summaryNone");
  return (
    <Fold title={t("aiSetup.speechLanguages.title")} meta={meta} id="speech-languages" testId="ai-speech-languages">
      <Explain text={t(view.speech ? "aiSetup.speechLanguages.hint" : "aiSetup.speechLanguages.noSpeech")} />
      {view.speech && (
        <ul className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {view.languages.map((l) => (
            <li key={l.code} className="flex justify-between gap-2" data-testid={`speech-language-${l.code}`}>
              <span>{languageLabel(l.code)}</span>
              <span className={l.reads ? "text-slate-500" : "text-amber-700 dark:text-amber-300"}>
                {l.reads ? l.vendors.map(vendorName).join(", ") : t("aiSetup.speechLanguages.english")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Fold>
  );
}
