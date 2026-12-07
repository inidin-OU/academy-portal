"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ORGANISATION_LEGAL_DOCUMENTS,
  type OrganisationLegalDocument,
  type OrganisationLegalDocumentView,
} from "@academy/contracts";
import { PublicMessage, PublicShell, Spinner, useDocumentTitle } from "@/components/catalog";
import { useLegalSite } from "@/components/organisation-legal";
import { api, ApiRequestError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { orgLegalHref } from "@/lib/organisation-legal";
import { useErrorText } from "@/lib/use-error-text";

const isDoc = (d: string): d is OrganisationLegalDocument =>
  (ORGANISATION_LEGAL_DOCUMENTS as readonly string[]).includes(d);

/**
 * /o/<slug>/legal/<document> (ADR 0350): one of the organisation's texts, signed in. Its own text is
 * shown here (a self-hosted portal has no website); an address or a Termly policy opens in a new tab.
 */
export function OrganisationLegalDocumentPage() {
  const params = useParams<{ slug: string; doc: string }>();
  const slug = decodeURIComponent(params.slug);
  const doc = params.doc;
  const { t, date } = useI18n();
  const { session } = useAuth();
  const errorText = useErrorText();
  const site = useLegalSite();
  const [view, setView] = useState<OrganisationLegalDocumentView | null>(null);
  const [error, setError] = useState<{ notFound: boolean; text: string } | null>(null);
  const token = session?.token;

  useEffect(() => {
    if (!token) return;
    if (!isDoc(doc)) return setError({ notFound: true, text: "" });
    let live = true;
    api.organisationLegalDocument(token, slug, doc).then(
      (v) => live && setView(v),
      (err: unknown) =>
        live && setError({ notFound: err instanceof ApiRequestError && err.status === 404, text: errorText(err) }),
    );
    return () => {
      live = false;
    };
    // errorText changes every render; reload only for another document.
  }, [token, slug, doc, errorText]);

  const organisation = view?.organisation;
  const title = view ? t(`admin.organisation.legal.docs.${view.doc}`) : null;
  useDocumentTitle(organisation && title ? `${title} · ${organisation.name}` : null);
  const legalHref = `/o/${encodeURIComponent(slug)}/legal`;

  return (
    <PublicShell organisation={organisation} homeHref={`/o/${encodeURIComponent(slug)}`}>
      {!view || !organisation ? (
        <PublicMessage>
          {error ? error.notFound ? t("catalog.notFound") : error.text : <Spinner className="text-brand-600" />}
        </PublicMessage>
      ) : (
        <article className="mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-16">
          {view.listed && (
            <Link
              href={legalHref}
              className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:underline"
            >
              <span aria-hidden>←</span> {t("catalog.legal.title", { organisation: organisation.name })}
            </Link>
          )}
          <h1 className="mt-4 mb-1 text-3xl font-bold tracking-tight break-words text-brand-600 sm:text-4xl">
            {title}
          </h1>
          <p className="mb-6 text-sm text-slate-500">{organisation.name}</p>
          {view.html !== null ? (
            <>
              {"text" in view.source && (
                <p className="mb-4 text-xs text-slate-500">
                  {t("catalog.legal.updated", { date: date(view.source.text.updatedAt) })}
                </p>
              )}
              {/* Sanitised by the API on saving (ADR 0350): no scripts, ids, images or raw HTML. */}
              <div className="legal-text" dangerouslySetInnerHTML={{ __html: view.html }} />
            </>
          ) : (
            <a
              href={orgLegalHref({ slug: organisation.slug, listed: view.listed }, view.doc, view.source, site)}
              target="_blank"
              rel="nofollow noopener noreferrer"
              className="font-medium text-brand-600 hover:underline"
            >
              {t("catalog.legal.open", { document: title ?? "" })} ↗
            </a>
          )}
        </article>
      )}
    </PublicShell>
  );
}
