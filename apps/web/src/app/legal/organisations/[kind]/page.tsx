"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { ContractKind, DpaSection } from "@academy/contracts";
import { PublicShell, useDocumentTitle } from "@/components/catalog";
import { AgreementText } from "@/components/organisation-contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/**
 * /legal/organisations/terms and /legal/organisations/dpa: the contracts an organisation accepts,
 * readable before it exists (ADR 0260); in the administration they show with its details filled in.
 * /legal/organisations/ranking: how the catalogue orders courses and providers (P2B Art. 5, ADR 0267), in the
 * reader's language (ADR 0331); the binding text is Annex F of the Terms, in English, linked below it.
 */
/** The main parameters of the ranking, in the reader's language (catalog.rankingPage). */
const RANKING_POINTS = ["courses", "providers", "home", "providerPage", "ratings", "paid"] as const;

function RankingText() {
  const { t } = useI18n();
  return (
    <div className="mt-8 space-y-4 text-slate-700 dark:text-slate-300">
      <p>{t("catalog.rankingPage.intro")}</p>
      <ul className="list-disc space-y-2 pl-6">
        {RANKING_POINTS.map((k) => (
          <li key={k}>{t(`catalog.rankingPage.${k}`)}</li>
        ))}
      </ul>
      <p className="text-sm text-slate-500">
        {t("catalog.rankingPage.binding")}{" "}
        <Link href="/legal/organisations/terms" className="font-medium text-brand-600 hover:underline">
          {t("catalog.rankingPage.terms")}
        </Link>
      </p>
    </div>
  );
}

export default function OrganisationContractRoute() {
  const { kind: raw } = useParams<{ kind: string }>();
  const kind: ContractKind = raw === "dpa" ? "dpa" : "terms";
  const ranking = raw === "ranking";
  const { t } = useI18n();
  const title = ranking ? t("catalog.platform.rankingTitle") : t(`admin.contracts.kinds.${kind}.title`);
  useDocumentTitle(title);
  const [doc, setDoc] = useState<{ version: string; sections: DpaSection[] } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!ranking) api.publicContract(kind).then(setDoc, () => setFailed(true));
  }, [kind, ranking]);
  if (ranking) {
    return (
      <PublicShell homeHref="/">
        <article className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
          <h1 className="text-3xl font-bold tracking-tight text-brand-600 sm:text-4xl">{title}</h1>
          <RankingText />
        </article>
      </PublicShell>
    );
  }
  return (
    <PublicShell homeHref="/">
      <article className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
        <h1 className="text-3xl font-bold tracking-tight text-brand-600 sm:text-4xl">{title}</h1>
        {doc && <p className="mt-2 text-sm text-slate-500">{t("admin.contracts.previewHint")}</p>}
        {failed ? (
          <p className="mt-8 text-slate-500">{t("common.legalMissing")}</p>
        ) : doc ? (
          <AgreementText sections={doc.sections} />
        ) : (
          <p className="mt-8 text-slate-500">{t("common.loading")}</p>
        )}
      </article>
    </PublicShell>
  );
}
