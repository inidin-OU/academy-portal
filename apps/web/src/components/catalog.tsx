"use client";

/** The public storefront: page frame, course cards, prices and an organisation's catalog page. */

import { usePortal } from "@/lib/portal";
import { PublicCourseOffers } from "@/components/course-offers";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { PublicCatalog, PublicCourse } from "@academy/contracts";
import { ApiRequestError, apiUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { BrandLogo, SiteFooter } from "./brand";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { LanguagePicker } from "./language-picker";
import { buttonClass } from "./ui";
import { CourseCover } from "./course-cover";
import { Stars } from "./rating";
import { PublicEventCard } from "./live-events";
import { ReportButton } from "./report-content";
import { AboutOrganisation, TrainerList } from "./catalog/organisation-sections";
import { PriceTag } from "./catalog-price";
export { usePrice, isPaid, PriceTag } from "./catalog-price";

/** "45 min", "2 hours", "1 h 30 min". */
export function useDuration() {
  const { t } = useI18n();
  return useCallback(
    (minutes: number) => {
      if (minutes < 60) return t("catalog.minutes", { count: Math.max(1, minutes) });
      const hours = Math.floor(minutes / 60);
      const rest = minutes % 60;
      return rest ? t("catalog.hoursMinutes", { hours, minutes: rest }) : t("catalog.hours", { count: hours });
    },
    [t],
  );
}

/** Sets the browser tab title while the page is shown. */
export function useDocumentTitle(title: string | null) {
  useEffect(() => {
    if (!title) return;
    const previous = document.title;
    document.title = title;
    return () => {
      document.title = previous;
    };
  }, [title]);
}

/** Header of the public pages: organisation name, language, sign in / my courses. */
export function PublicHeader({
  organisation,
  homeHref,
}: {
  organisation?: { name: string; slug?: string } | null;
  homeHref: string;
}) {
  const { t } = useI18n();
  const { session, ready } = useAuth();
  return (
    <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
        <BrandLogo href={homeHref} />
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <LanguagePicker compact />
          {ready &&
            (session ? (
              <Link href="/home" className={buttonClass("secondary", "px-3 whitespace-nowrap")}>
                {t("catalog.myCourses")}
              </Link>
            ) : (
              // On an organisation's pages, the sign-in page also offers its company sign-in.
              <Link
                href={organisation?.slug ? `/login?org=${encodeURIComponent(organisation.slug)}` : "/login"}
                className={buttonClass("primary", "px-4 whitespace-nowrap")}
              >
                {t("catalog.signIn")}
              </Link>
            ))}
        </div>
      </div>
    </header>
  );
}

/** Footer of the public pages. */
export function PublicFooter(_props: { organisation?: { name: string } | null }) {
  return <SiteFooter />;
}

/** Page frame for the storefront: header, content, footer. */
export function PublicShell({
  organisation,
  homeHref,
  children,
}: {
  organisation?: { name: string; slug?: string } | null;
  homeHref: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col overflow-x-hidden">
      <PublicHeader organisation={organisation} homeHref={homeHref} />
      <main className="flex-1">{children}</main>
      <PublicFooter organisation={organisation} />
    </div>
  );
}

/** Loading, not found and error states of the public pages. */
export function PublicMessage({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-24 text-center">
      <p className="text-slate-600 dark:text-slate-400">{children}</p>
      {action}
    </div>
  );
}

/** A small turning ring while something loads. */
export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-block size-5 animate-spin rounded-full border-2 border-current border-r-transparent ${className ?? ""}`}
    />
  );
}

function Meta({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {icon}
      {children}
    </span>
  );
}

/** Icon for the number of lessons. */
export const LessonsIcon = () => (
  <svg viewBox="0 0 20 20" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
    <path d="M3 5.5h14M3 10h14M3 14.5h9" strokeLinecap="round" />
  </svg>
);
/** Icon for a duration. */
export const ClockIcon = () => (
  <svg viewBox="0 0 20 20" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
    <circle cx="10" cy="10" r="7" />
    <path d="M10 6v4l2.5 2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Lessons and total time of a course. */
export function CourseMeta({
  course,
  className,
}: {
  course: Pick<PublicCourse, "lessons" | "minutes" | "ratingAverage" | "ratingCount">;
  className?: string;
}) {
  const { t } = useI18n();
  const duration = useDuration();
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 ${className ?? ""}`}>
      <Meta icon={<LessonsIcon />}>{t("catalog.lessons", { count: course.lessons })}</Meta>
      {course.minutes > 0 && <Meta icon={<ClockIcon />}>{duration(course.minutes)}</Meta>}
      <Stars average={course.ratingAverage} count={course.ratingCount} />
    </div>
  );
}

/** A course card in the public catalog, linking to the course page. */
export function PublicCourseCard({
  course,
  href,
  index,
  organisation,
}: {
  course: PublicCourse;
  href: string;
  index: number;
  organisation?: string;
}) {
  const { t } = useI18n();
  return (
    <Link
      href={href}
      className="group flex w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
    >
      <CourseCover coverUrl={course.coverUrl} index={index} />
      <div className="flex flex-1 flex-col p-5">
        {organisation && (
          <p className="mb-1 truncate text-xs font-semibold tracking-wide text-teal-600 uppercase">{organisation}</p>
        )}
        <h3 className="text-lg font-semibold tracking-tight break-words text-brand-600">{course.title}</h3>
        {course.summary && <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-slate-500">{course.summary}</p>}
        <CourseMeta course={course} className="mt-4 mb-5 text-sm text-slate-500" />
        <div className="mt-auto flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <PriceTag course={course} />
          <span className="text-sm font-semibold text-teal-600">
            {t("catalog.viewCourse")}{" "}
            <span aria-hidden className="inline-block transition group-hover:translate-x-0.5">
              →
            </span>
          </span>
        </div>
      </div>
    </Link>
  );
}

/** Hero and course grid of an organisation's public catalog. */
export function CatalogView({ catalog }: { catalog: PublicCatalog }) {
  const { t } = useI18n();
  const { brand: portalBrand } = usePortal();
  const { organisation, courses } = catalog;
  const href = (c: PublicCourse) => `/o/${encodeURIComponent(organisation.slug)}/courses/${c.id}`;
  const featured = courses[0];
  return (
    <>
      <section className="hero-glow relative overflow-hidden border-b border-slate-200">
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[1.15fr_0.85fr]">
          <div className="min-w-0">
            {organisation.logoUrl ? (
              <img
                src={apiUrl(organisation.logoUrl)}
                alt={organisation.name}
                className="h-16 max-w-64 object-contain object-left sm:h-20"
              />
            ) : (
              <p className="inline-flex items-center gap-2 rounded-full bg-teal-50 px-3.5 py-1.5 text-sm font-semibold text-teal-600">
                <span aria-hidden className="size-2 rounded-full bg-teal-500" />
                {organisation.name}
              </p>
            )}
            <h1 className="mt-5 text-4xl font-bold tracking-tight break-words text-brand-600 sm:text-5xl lg:text-[3.4rem] lg:leading-[1.08]">
              {t("catalog.headline", { organisation: organisation.name })}
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed break-words whitespace-pre-wrap text-slate-500">
              {(portalBrand?.enabled && portalBrand.welcome) || organisation.tagline || t("catalog.intro")}
            </p>
            {courses.length > 0 && (
              <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
                <a href="#catalog-courses" className={buttonClass("primary", "px-5 py-3 text-base")}>
                  {t("catalog.browse")} <span aria-hidden>→</span>
                </a>
                <span className="font-semibold text-brand-600">
                  {t("catalog.courseCount", { count: courses.length })}
                </span>
              </div>
            )}
          </div>
          {featured && (
            <div aria-hidden className="relative hidden h-80 lg:block">
              <div className="absolute top-0 left-4 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-md">
                <CourseCover coverUrl={featured.coverUrl} index={0} className="h-32" />
                <div className="p-5">
                  <p className="truncate font-semibold text-brand-600">{featured.title}</p>
                  <CourseMeta course={featured} className="mt-2 text-sm text-slate-500" />
                  <div className="mt-4 h-2 overflow-hidden rounded-full bg-brand-50">
                    <div className="h-full w-2/3 rounded-full bg-gradient-to-r from-teal-500 to-teal-100" />
                  </div>
                </div>
              </div>
              <div className="absolute right-0 bottom-6 flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-md">
                <span
                  className="grid size-14 place-items-center rounded-full"
                  style={{ background: "conic-gradient(var(--color-teal-500) 0 68%, var(--color-teal-50) 0)" }}
                >
                  <span className="grid size-10 place-items-center rounded-full bg-white text-teal-600">
                    <svg
                      viewBox="0 0 24 24"
                      className="size-5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M20 6L9 17l-5-5" />
                    </svg>
                  </span>
                </span>
                <span className="space-y-2">
                  <span className="block h-2.5 w-24 rounded-full bg-brand-100" />
                  <span className="block h-2 w-16 rounded-full bg-slate-100" />
                </span>
              </div>
              <div className="absolute top-2 right-6 grid size-12 place-items-center rounded-full bg-amber-300 text-brand-600 shadow-md">
                <svg viewBox="0 0 24 24" className="size-6" fill="currentColor">
                  <path d="M12 2l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 17l-6.1 3.4 1.5-6.8L2.2 9l6.9-.7z" />
                </svg>
              </div>
            </div>
          )}
        </div>
      </section>
      <section
        className="mx-auto max-w-6xl scroll-mt-20 px-4 py-12 sm:px-6 sm:py-16"
        id="catalog-courses"
        aria-labelledby="catalog-courses-title"
      >
        <div className="mb-6">
          <h2 id="catalog-courses-title" className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">
            {t("catalog.coursesHeading")}
          </h2>
        </div>
        {courses.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center text-slate-500">
            {t("catalog.empty")}
          </p>
        ) : (
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {courses.map((c, i) => (
              <li key={c.id} className="flex min-w-0">
                <PublicCourseCard course={c} href={href(c)} index={i} />
              </li>
            ))}
          </ul>
        )}
      </section>
      {catalog.events.length > 0 && (
        <section className="mx-auto max-w-6xl px-4 pb-12 sm:px-6 sm:pb-16" aria-labelledby="catalog-events-title">
          <h2 id="catalog-events-title" className="mb-6 text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">
            {t("catalog.events.heading")}
          </h2>
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {catalog.events.map((e) => (
              <li key={e.id} className="flex min-w-0">
                <PublicEventCard event={e} href={`/o/${encodeURIComponent(organisation.slug)}/events/${e.id}`} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {catalog.trainers.length > 0 && <TrainerList slug={organisation.slug} trainers={catalog.trainers} />}
      <PublicCourseOffers slug={organisation.slug} />
      <AboutOrganisation organisation={organisation} />
      {/* Signed in, anyone may report the page (ADR 0332); the button shows nothing otherwise. */}
      <div className="mx-auto max-w-6xl px-4 pb-8 sm:px-6">
        <ReportButton kind="organisation" slug={organisation.slug} label={organisation.name} />
      </div>
    </>
  );
}

/** A whole catalog page: loads the catalog, then shows it (or a not-found / error message). */
export function CatalogPage({
  load,
  homeHref,
  onUnavailable,
  quietLoading,
}: {
  load: () => Promise<PublicCatalog>;
  homeHref: string;
  /** Return true to handle a failed load yourself (e.g. redirect) instead of showing an error. */
  onUnavailable?: (err: unknown) => boolean;
  /** Render nothing until loaded (the main page may redirect instead). */
  quietLoading?: boolean;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [catalog, setCatalog] = useState<PublicCatalog | null>(null);
  const [error, setError] = useState<{ notFound: boolean; text: string } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setError(null);
    load().then(
      (c) => live && setCatalog(c),
      (err: unknown) => {
        if (!live || onUnavailable?.(err)) return;
        setError({ notFound: err instanceof ApiRequestError && err.status === 404, text: errorText(err) });
      },
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `onUnavailable` is read only when a load fails; a new callback from the parent (often inline) must not reload the catalog.
  }, [load, attempt, errorText]);

  useDocumentTitle(catalog ? t("catalog.pageTitle", { organisation: catalog.organisation.name }) : null);

  if (quietLoading && !catalog && !error) return null;

  return (
    <PublicShell organisation={catalog?.organisation} homeHref={homeHref}>
      {catalog ? (
        <CatalogView catalog={catalog} />
      ) : error ? (
        <PublicMessage
          action={
            error.notFound ? (
              <Link href="/" className={buttonClass("secondary")}>
                {t("catalog.backHome")}
              </Link>
            ) : (
              <button type="button" className={buttonClass("secondary")} onClick={() => setAttempt((a) => a + 1)}>
                {t("catalog.tryAgain")}
              </button>
            )
          }
        >
          {error.notFound ? t("catalog.notFound") : error.text}
        </PublicMessage>
      ) : (
        <PublicMessage>
          <Spinner className="text-brand-600" />
          <span className="sr-only">{t("catalog.loading")}</span>
        </PublicMessage>
      )}
    </PublicShell>
  );
}
