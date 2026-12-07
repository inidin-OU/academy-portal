"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { OrganisationCard, PlatformCourse, PublicPage, PublicPlatform } from "@academy/contracts";
import { api, apiUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useOperator } from "@/lib/portal";
import { useErrorText } from "@/lib/use-error-text";
import { initials } from "./avatar";
import { PublicCourseCard, PublicShell, Spinner, useDocumentTitle } from "./catalog";
import { buttonClass, ErrorText, Input } from "./ui";

/**
 * A list on the start page that can be searched and extended page by page. Starts from the page
 * the start page loaded; a new search replaces the list once the visitor stops typing.
 */
function useSearchList<T>(first: PublicPage<T>, load: (q: string, offset: number) => Promise<PublicPage<T>>) {
  const errorText = useErrorText();
  const [q, setQ] = useState("");
  const [list, setList] = useState(first);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const searched = useRef("");

  useEffect(() => {
    const text = q.trim();
    if (text === searched.current) return;
    const timer = setTimeout(() => {
      searched.current = text;
      setBusy(true);
      setError(null);
      load(text, 0)
        .then(
          (page) => searched.current === text && setList(page),
          (err: unknown) => setError(errorText(err)),
        )
        .finally(() => setBusy(false));
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- search again only when the text changes: load is a new arrow on every render, taken from the render where the text changed, and listing it would restart the 300 ms wait on unrelated renders.
  }, [q, errorText]);

  const more = async () => {
    if (list.next === null) return;
    setBusy(true);
    setError(null);
    try {
      const page = await load(searched.current, list.next);
      setList((l) => ({ ...page, items: [...l.items, ...page.items] }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return { q, setQ, list, busy, error, more, searching: searched.current !== "" };
}

/** Heading, search field, results and "show more" of one start page section. */
function SearchSection<T>({
  id,
  title,
  searchLabel,
  state,
  empty,
  noMatch,
  children,
}: {
  id: string;
  title: string;
  searchLabel: string;
  state: ReturnType<typeof useSearchList<T>>;
  empty: string;
  noMatch: string;
  children: (items: T[]) => ReactNode;
}) {
  const { t } = useI18n();
  const { q, setQ, list, busy, error, more, searching } = state;
  return (
    <section
      className="mx-auto max-w-6xl scroll-mt-20 px-4 py-12 sm:px-6 sm:py-16"
      id={id}
      aria-labelledby={`${id}-title`}
    >
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <h2 id={`${id}-title`} className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">
          {title}
        </h2>
        <div className="relative w-full sm:w-72">
          <Input
            type="search"
            aria-label={searchLabel}
            placeholder={searchLabel}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={100}
          />
          {busy && <Spinner className="absolute top-1/2 right-3 size-4 -translate-y-1/2 text-slate-400" />}
        </div>
      </div>
      <ErrorText error={error} />
      {list.items.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center text-slate-500">
          {searching ? noMatch : empty}
        </p>
      ) : (
        <>
          <p className="mb-4 text-sm text-slate-500" aria-live="polite">
            {t("catalog.platform.shown", { shown: list.items.length, total: list.total })}
          </p>
          {children(list.items)}
          {list.next !== null && (
            <div className="mt-8 text-center">
              <button
                type="button"
                className={buttonClass("secondary", "px-5")}
                disabled={busy}
                onClick={() => void more()}
              >
                {t("catalog.platform.more")}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function ProviderCard({ org }: { org: OrganisationCard }) {
  const { t } = useI18n();
  return (
    <Link
      href={`/o/${encodeURIComponent(org.slug)}`}
      className="group flex w-full min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
    >
      <div className="flex h-16 items-center">
        {org.logoUrl ? (
          <img
            src={apiUrl(org.logoUrl)}
            alt=""
            className="max-h-16 max-w-full object-contain object-left"
            loading="lazy"
          />
        ) : (
          <span
            aria-hidden
            className="grid size-14 place-items-center rounded-xl bg-teal-100 text-xl font-bold text-teal-700"
          >
            {initials(org.name) || "?"}
          </span>
        )}
      </div>
      <h3 className="mt-4 text-lg font-semibold tracking-tight break-words text-brand-600">{org.name}</h3>
      {org.tagline && <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-slate-500">{org.tagline}</p>}
      <div className="mt-auto pt-5">
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <span className="text-sm text-slate-500">{t("catalog.courseCount", { count: org.courseCount })}</span>
          <span className="text-sm font-semibold text-teal-600">
            {t("catalog.platform.visit")}{" "}
            <span aria-hidden className="inline-block transition group-hover:translate-x-0.5">
              →
            </span>
          </span>
        </div>
      </div>
    </Link>
  );
}

/** The platform's catalogue for signed-in people (ADR 0337): courses of all providers, and the directory of providers. */
export function PlatformView({ platform }: { platform: PublicPlatform }) {
  const { t } = useI18n();
  const token = useAuth().session?.token ?? "";
  const courses = useSearchList<PlatformCourse>(platform.courses, (q, offset) => api.publicCourses(token, q, offset));
  const providers = useSearchList<OrganisationCard>(platform.organisations, (q, offset) =>
    api.publicOrganisations(token, q, offset),
  );
  const operator = useOperator();
  useDocumentTitle(operator.product);

  return (
    <PublicShell homeHref="/">
      <section className="hero-glow relative overflow-hidden border-b border-slate-200">
        <div className="relative mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
          <h1 className="max-w-3xl text-4xl font-bold tracking-tight break-words text-brand-600 sm:text-5xl lg:text-[3.4rem] lg:leading-[1.08]">
            {t("catalog.platform.headline")}
          </h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-slate-500">{t("catalog.platform.intro")}</p>
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
            {platform.courses.total > 0 && (
              <a href="#platform-courses" className={buttonClass("primary", "px-5 py-3 text-base")}>
                {t("catalog.browse")} <span aria-hidden>→</span>
              </a>
            )}
            <a href="#platform-providers" className={buttonClass("secondary", "px-5 py-3 text-base")}>
              {t("catalog.platform.findProvider")}
            </a>
            <span className="font-semibold text-brand-600">
              {t("catalog.courseCount", { count: platform.courses.total })} ·{" "}
              {t("catalog.platform.providerCount", { count: platform.organisations.total })}
            </span>
          </div>
        </div>
      </section>

      <SearchSection
        id="platform-courses"
        title={t("catalog.platform.coursesHeading")}
        searchLabel={t("catalog.platform.searchCourses")}
        state={courses}
        empty={t("catalog.empty")}
        noMatch={t("catalog.platform.noCourseMatch")}
      >
        {(items) => (
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((c, i) => (
              <li key={c.id} className="flex min-w-0">
                <PublicCourseCard
                  course={c}
                  href={`/o/${encodeURIComponent(c.organisation.slug)}/courses/${c.id}`}
                  index={i}
                  organisation={c.organisation.name}
                />
              </li>
            ))}
          </ul>
        )}
      </SearchSection>

      <div className="border-t border-slate-200 bg-slate-50/60">
        <SearchSection
          id="platform-providers"
          title={t("catalog.platform.providersHeading")}
          searchLabel={t("catalog.platform.searchProviders")}
          state={providers}
          empty={t("catalog.platform.noProviders")}
          noMatch={t("catalog.platform.noProviderMatch")}
        >
          {(items) => (
            <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((o) => (
                <li key={o.slug} className="flex min-w-0">
                  <ProviderCard org={o} />
                </li>
              ))}
            </ul>
          )}
        </SearchSection>
      </div>
      <p className="mx-auto max-w-6xl px-4 pb-10 text-xs text-slate-500 sm:px-6">
        <Link href="/legal/organisations/ranking" className="hover:underline">
          {t("catalog.platform.ranking")}
        </Link>
      </p>
    </PublicShell>
  );
}
