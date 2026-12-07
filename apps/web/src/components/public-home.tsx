"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { PublicPlatform } from "@academy/contracts";
import { CatalogPage, PublicMessage, PublicShell } from "@/components/catalog";
import { PlatformView } from "@/components/platform";
import { buttonClass } from "@/components/ui";
import { api, ApiRequestError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { usePortal } from "@/lib/portal";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * The main page: courses and providers of all published organisations. A server that names one
 * organisation (the admin console's public catalogue setting) shows that organisation's catalog instead; a server where no
 * organisation is published yet sends people to sign-in.
 */
export default function Index() {
  const { context } = usePortal();
  const { session, ready } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [platform, setPlatform] = useState<PublicPlatform | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const token = session?.token ?? null;
  const loadHome = useCallback(
    () =>
      context.custom && context.branding
        ? api.publicCatalog(token ?? "", context.branding.slug)
        : api.publicHome(token ?? ""),
    [context, token],
  );

  const custom = context.custom;
  const customSlug = context.branding?.slug;
  useEffect(() => {
    // Signed in only (ADR 0337).
    if (!token) return;
    let live = true;
    if (custom) {
      setPlatform({
        catalogOrg: customSlug!,
        courses: { items: [], total: 0, next: null },
        organisations: { items: [], total: 1, next: null },
      });
      return;
    }
    setError(null);
    api.publicPlatform(token).then(
      (p) => live && setPlatform(p),
      (err: unknown) => live && setError(errorText(err)),
    );
    return () => {
      live = false;
    };
  }, [attempt, token, custom, customSlug, errorText]);

  const unavailable = platform !== null && !platform.catalogOrg && platform.organisations.total === 0;
  useEffect(() => {
    if (unavailable && ready) router.replace(session ? "/home" : "/login");
  }, [unavailable, ready, session, router]);

  if (error) {
    return (
      <PublicShell homeHref="/">
        <PublicMessage
          action={
            <button type="button" className={buttonClass("secondary")} onClick={() => setAttempt((a) => a + 1)}>
              {t("catalog.tryAgain")}
            </button>
          }
        >
          {error}
        </PublicMessage>
      </PublicShell>
    );
  }
  if (!platform || unavailable) return null;
  if (platform.catalogOrg) {
    // The named organisation hasn't published its page (yet): same as an empty server.
    const onUnavailable = (err: unknown) => {
      const missing = err instanceof ApiRequestError && err.status === 404;
      if (missing) router.replace(session ? "/home" : "/login");
      return missing;
    };
    return <CatalogPage load={loadHome} homeHref="/" onUnavailable={onUnavailable} quietLoading />;
  }
  return <PlatformView platform={platform} />;
}
