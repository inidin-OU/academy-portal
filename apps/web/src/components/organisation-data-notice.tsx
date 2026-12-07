"use client";

import { useEffect, useState } from "react";
import type { DataForOrganisationView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { organisationPrivacyHref } from "@/lib/privacy-notices";

type Of = { course: string } | { event: string; invite?: string } | { class: string };

/**
 * Before a free learner joins or books (ADR 0312): which learning data the organisation receives
 * for this course, live session or class, as the API derives it from what it holds, and the
 * organisation's privacy notice. Information only: nothing to tick.
 */
export function OrganisationDataNotice({ slug, of, className = "" }: { slug: string; of: Of; className?: string }) {
  const { t } = useI18n();
  const { session } = useAuth();
  const token = session?.token;
  const key = JSON.stringify(of);
  const [view, setView] = useState<DataForOrganisationView | null>(null);
  useEffect(() => {
    if (!token) return;
    let live = true;
    api.learnerData(token, slug, JSON.parse(key) as Of).then(
      (v) => live && setView(v),
      () => live && setView(null),
    );
    return () => {
      live = false;
    };
  }, [token, slug, key]);
  if (!view) return null;
  const organisation = view.organisation.name;
  const href = organisationPrivacyHref(view.organisation);
  return (
    <div className={`space-y-1.5 text-left text-xs text-slate-500 ${className}`} data-testid="organisation-data-notice">
      <p className="font-medium text-slate-600 dark:text-slate-300">
        {t(`catalog.shared.title.${view.for}`, { organisation })}
      </p>
      <ul className="list-disc space-y-0.5 pl-4">
        {view.shared.map((k) => (
          <li key={k}>{t(`catalog.shared.items.${k}`, { organisation })}</li>
        ))}
      </ul>
      <p>{t("catalog.shared.notShared")}</p>
      {href ? (
        <p>
          <a href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-teal-700 underline">
            {t(`common.privacyLinks.organisation.${view.for}`, { organisation })}
          </a>
        </p>
      ) : (
        <p>{t("common.privacyLinks.missingNamed", { organisation })}</p>
      )}
    </div>
  );
}
