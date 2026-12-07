"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { PublicCatalog } from "@academy/contracts";
import { PublicMessage, PublicShell, Spinner, useDocumentTitle } from "@/components/catalog";
import { OrganisationLegalTabs } from "@/components/organisation-legal";
import { useAuth } from "@/lib/auth";
import { api, ApiRequestError } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** An organisation's own legal texts (ADR 0250), beside the Academy's in the footer. */
export function OrganisationLegalPage() {
  const { slug: rawSlug } = useParams<{ slug: string }>();
  const slug = decodeURIComponent(rawSlug);
  const { t } = useI18n();
  const errorText = useErrorText();
  const [catalog, setCatalog] = useState<PublicCatalog | null>(null);
  const [error, setError] = useState<{ notFound: boolean; text: string } | null>(null);

  // Signed in (ADR 0337): the page sits behind the sign-in, its data too.
  const token = useAuth().session?.token ?? null;

  useEffect(() => {
    if (!token) return;
    let live = true;
    api.publicCatalog(token, slug).then(
      (c) => live && setCatalog(c),
      (err: unknown) =>
        live && setError({ notFound: err instanceof ApiRequestError && err.status === 404, text: errorText(err) }),
    );
    return () => {
      live = false;
    };
    // errorText changes every render; reload only for another organisation.
  }, [slug, token, errorText]);

  const organisation = catalog?.organisation;
  useDocumentTitle(organisation ? t("catalog.legal.title", { organisation: organisation.name }) : null);
  const catalogHref = `/o/${encodeURIComponent(slug)}`;

  return (
    <PublicShell organisation={organisation} homeHref={catalogHref}>
      {!organisation ? (
        <PublicMessage>
          {error ? error.notFound ? t("catalog.notFound") : error.text : <Spinner className="text-brand-600" />}
        </PublicMessage>
      ) : (
        <article className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
          <Link
            href={catalogHref}
            className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:underline"
          >
            <span aria-hidden>←</span> {t("catalog.legal.back", { organisation: organisation.name })}
          </Link>
          <h1 className="mt-4 mb-6 text-3xl font-bold tracking-tight break-words text-brand-600 sm:text-4xl">
            {t("catalog.legal.title", { organisation: organisation.name })}
          </h1>
          <OrganisationLegalTabs slug={organisation.slug} organisation={organisation.name} legal={organisation.legal} />
        </article>
      )}
    </PublicShell>
  );
}
