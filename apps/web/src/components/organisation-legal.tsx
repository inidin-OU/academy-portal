"use client";

import { useEffect, useState } from "react";
import type { OrganisationLegalDocument, OrganisationLegalLink, OrganisationLegalLinks } from "@academy/contracts";
import { legalSite, orgLegalHref, publishedLegal, websiteProfileHref } from "@/lib/organisation-legal";
import { useI18n } from "@/lib/i18n";
import { useOperator } from "@/lib/portal";

export { orgLegalHref, publishedLegal };

/** The website's address (read after mounting, like the footer's), null for none. */
export function useLegalSite(): string | null {
  const [site, setSite] = useState<string | null>(null);
  useEffect(() => setSite(legalSite()), []);
  return site;
}

/**
 * A published organisation's documents as linked from its pages in the portal (ADR 0350): its pages
 * are on the website too, unless this is a single instance, which has none.
 */
function usePublishedOwner(slug: string) {
  const single = useOperator().mode === "single";
  const site = useLegalSite();
  return { owner: { slug, listed: !single }, site };
}

/** The tooltip of a link to an organisation's text: its own page, its text at Termly, or its own text. */
function useLinkTitle(organisation: string) {
  const { t } = useI18n();
  return (source: OrganisationLegalLink) =>
    "url" in source
      ? t("catalog.legal.opensExternal", { organisation })
      : "termlyId" in source
        ? t("catalog.legal.opensTermly", { organisation })
        : t("catalog.legal.opensOwn", { organisation });
}

/** Links to the organisation's legal texts (ADR 0250), separated by dots; each opens in a new tab. */
export function OrganisationLegalLinks({
  slug,
  organisation,
  legal,
  only,
  className,
}: {
  slug: string;
  organisation: string;
  legal: OrganisationLegalLinks;
  only?: readonly OrganisationLegalDocument[];
  className?: string;
}) {
  const { t } = useI18n();
  const title = useLinkTitle(organisation);
  const { owner, site } = usePublishedOwner(slug);
  const docs = publishedLegal(legal, only);
  if (!docs.length) return null;
  return (
    <span className={className}>
      {docs.map(({ doc, source }, i) => (
        <span key={doc}>
          {i > 0 && <span aria-hidden> · </span>}
          <a
            href={orgLegalHref(owner, doc, source, site)}
            target="_blank"
            rel="nofollow noopener noreferrer"
            title={title(source)}
            className="font-medium text-teal-700 hover:underline"
          >
            {t(`admin.organisation.legal.docs.${doc}`)}
          </a>
        </span>
      ))}
    </span>
  );
}

/**
 * The organisation's Legal page (/o/<slug>/legal): a link per published document, each opening the
 * organisation's own page, its text at Termly or its own text in a new tab. No Termly frame (ADR
 * 0314). Where the website shows the organisation, a link to its profile there (ADR 0350).
 */
export function OrganisationLegalTabs({
  slug,
  organisation,
  legal,
}: {
  slug: string;
  organisation: string;
  legal: OrganisationLegalLinks;
}) {
  const { t } = useI18n();
  const title = useLinkTitle(organisation);
  const { owner, site } = usePublishedOwner(slug);
  const profile = websiteProfileHref(owner, site);
  const docs = publishedLegal(legal);
  return (
    <div className="space-y-6">
      <p className="max-w-3xl text-slate-600">{t("catalog.legal.intro", { organisation })}</p>
      {docs.length === 0 ? (
        <p className="text-slate-500">{t("catalog.legal.none", { organisation })}</p>
      ) : (
        <nav aria-label={t("catalog.legal.heading")} className="flex flex-wrap gap-2">
          {docs.map(({ doc, source }) => (
            <a
              key={doc}
              href={orgLegalHref(owner, doc, source, site)}
              target="_blank"
              rel="nofollow noopener noreferrer"
              title={title(source)}
              className="rounded-full bg-slate-100 px-3.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-200"
            >
              {t(`admin.organisation.legal.docs.${doc}`)} <span aria-hidden>↗</span>
            </a>
          ))}
        </nav>
      )}
      {profile && (
        <p className="text-sm">
          <a href={profile} target="_blank" rel="noopener" className="font-medium text-brand-600 hover:underline">
            {t("catalog.legal.onWebsite", { organisation })} ↗
          </a>
        </p>
      )}
    </div>
  );
}
