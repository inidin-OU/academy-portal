"use client";
/**
 * The public course page of an organisation: cover, outline and the price box (`CallToAction`), which registers,
 * joins, buys or opens. The price box's views without state are in `_call-to-action-parts.tsx`.
 */
import { ReportButton } from "@/components/report-content";
import Link from "next/link";
import { CourseCover } from "@/components/course-cover";
import { HlsVideo } from "@/components/hls-video";
import { AiBadge } from "@/components/ai-badge";
import { CoverCreditLine } from "@/components/cover-picker";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import type { CourseAccessState, PublicCourseDetail } from "@academy/contracts";
import {
  ClockIcon,
  CourseMeta,
  isPaid,
  PriceTag,
  PublicMessage,
  PublicShell,
  Spinner,
  useDocumentTitle,
  useDuration,
} from "@/components/catalog";
import { Button, ErrorText, buttonClass } from "@/components/ui";
import { api, ApiRequestError } from "@/lib/api";
import { BookingConsent } from "@/components/booking-consent";
import { OrganisationDataNotice } from "@/components/organisation-data-notice";
import { usePrivacyNotice } from "@/lib/privacy-notices";
import { SellerNotice } from "@/components/seller-notice";
import { usePaymentOptions } from "@/components/pay-on-invoice";
import { useAuth } from "@/lib/auth";
import {
  confirmingElement,
  errorOrLoading,
  isSameOrg,
  Loading,
  Note,
  offerElement,
  ownedElement,
  processingElement,
  SignInHint,
  welcomeElement,
} from "./_call-to-action-parts";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Fold } from "@/components/fold";

const POLL_EVERY_MS = 2000;
const POLL_FOR_MS = 60_000;

export function PublicCoursePage() {
  return (
    <Suspense fallback={null}>
      <CourseDetailPage />
    </Suspense>
  );
}

function CourseDetailPage() {
  const { slug: rawSlug, id } = useParams<{ slug: string; id: string }>();
  const slug = decodeURIComponent(rawSlug);
  const { t } = useI18n();
  const errorText = useErrorText();
  const [course, setCourse] = useState<PublicCourseDetail | null>(null);
  const [error, setError] = useState<{ notFound: boolean; text: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Signed in (ADR 0337): the page sits behind the sign-in, its data too.
  const token = useAuth().session?.token ?? null;

  useEffect(() => {
    if (!token) return;
    let live = true;
    setError(null);
    api.publicCourse(token, slug, id).then(
      (c) => live && setCourse(c),
      (err: unknown) =>
        live && setError({ notFound: err instanceof ApiRequestError && err.status === 404, text: errorText(err) }),
    );
    return () => {
      live = false;
    };
    // errorText changes every render; reload only for another course or a retry.
  }, [slug, id, attempt, token, errorText]);

  useDocumentTitle(course ? `${course.title} · ${course.organisation.name}` : null);
  const catalogHref = `/o/${encodeURIComponent(slug)}`;

  if (!course) {
    return (
      <PublicShell homeHref={catalogHref}>
        {error ? (
          <PublicMessage
            action={
              error.notFound ? (
                <Link href={catalogHref} className={buttonClass("secondary")}>
                  {t("catalog.course.back")}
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

  return (
    <PublicShell organisation={course.organisation} homeHref={catalogHref}>
      <section className="border-b border-slate-200 bg-gradient-to-b from-brand-50 to-white dark:border-slate-800 dark:from-slate-900 dark:to-slate-950">
        <div
          className={`mx-auto grid max-w-6xl items-center gap-8 px-4 py-10 sm:px-6 sm:py-14 ${course.previewVideo || course.coverUrl ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]" : ""}`}
        >
          <div className="min-w-0">
            <Link
              href={catalogHref}
              className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:underline dark:text-brand-100"
            >
              <span aria-hidden>←</span> {t("catalog.course.back")}
            </Link>
            <h1 className="mt-4 max-w-3xl text-3xl font-bold tracking-tight break-words sm:text-4xl">{course.title}</h1>
            {course.summary && (
              <p className="mt-4 max-w-3xl text-lg text-slate-600 dark:text-slate-400">{course.summary}</p>
            )}
            <CourseMeta course={course} className="mt-5 text-sm text-slate-600 dark:text-slate-400" />
            <div className="mt-3">
              <ReportButton kind="course" id={course.id} label={course.title} />
            </div>
          </div>
          {course.previewVideo ? (
            <div className="space-y-2">
              <HlsVideo
                playbackUrl={course.previewVideo.playbackUrl}
                posterUrl={course.previewVideo.posterUrl ?? course.coverUrl}
                label={course.title}
                className="aspect-video rounded-2xl shadow-md"
              />
              <AiBadge provider={course.previewVideo.aiProvider} />
            </div>
          ) : (
            course.coverUrl && (
              <div className="space-y-1.5">
                <CourseCover coverUrl={course.coverUrl} className="aspect-video rounded-2xl shadow-md" />
                <CoverCreditLine credit={course.coverCredit} />
              </div>
            )
          )}
        </div>
      </section>

      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <aside className="lg:sticky lg:top-20 lg:order-last">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <PriceTag course={course} large />
            <p className="mt-1 text-sm text-slate-500">
              {isPaid(course) ? t("catalog.course.oneTime") : t("catalog.course.freeNote")}
            </p>
            <div className="mt-5">
              <CallToAction course={course} slug={slug} />
            </div>
            {/* Buying shows who sells in its window, right above the order button (P16). */}
            {(!isPaid(course) || !course.payments) && (
              <SellerNotice
                of="course"
                paid={isPaid(course)}
                seller={course.seller}
                organisation={course.organisation.name}
                slug={slug}
                legal={course.legal}
              />
            )}
          </div>
        </aside>
        <Outline course={course} />
      </div>
    </PublicShell>
  );
}

const typeIcons: Record<string, ReactNode> = {
  video: (
    <path
      d="M4 5.5h8.5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Zm9.5 3 3.5-2v7l-3.5-2"
      strokeLinejoin="round"
    />
  ),
  reading: (
    <path
      d="M10 5.5c-1.5-1-3.5-1.5-6.5-1.5v11c3 0 5 .5 6.5 1.5m0-11c1.5-1 3.5-1.5 6.5-1.5v11c-3 0-5 .5-6.5 1.5m0-11v11"
      strokeLinejoin="round"
    />
  ),
  quiz: (
    <path
      d="M7.5 7.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7M10 14.5v.5M10 17.5a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Z"
      strokeLinecap="round"
    />
  ),
  lab: <path d="m7 6.5-4 3.5 4 3.5m6-7 4 3.5-4 3.5M11.5 4.5l-3 11" strokeLinecap="round" strokeLinejoin="round" />,
  live_recording: <path d="M10 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 4.5a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Z" />,
  presentation: <path d="M3 4h14v9H3ZM10 13v3m-3 1h6" strokeLinecap="round" strokeLinejoin="round" />,
  whiteboard: (
    <path
      d="M3 3.5h14v10H3ZM10 13.5v3m-3 1h6M6 10c1-2 2-3 3-1.5s2 .5 3-2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
  diagram: (
    <path
      d="M4 10a2 2 0 1 0 4 0 2 2 0 0 0-4 0ZM13 5a2 2 0 1 0 4 0 2 2 0 0 0-4 0ZM13 15a2 2 0 1 0 4 0 2 2 0 0 0-4 0ZM7.8 9l5.4-3M7.8 11l5.4 3"
      strokeLinecap="round"
    />
  ),
};
const defaultIcon = <path d="M5 3.5h6.5L15 7v9.5H5Zm6.5 0V7H15" strokeLinejoin="round" />;

function Outline({ course }: { course: PublicCourseDetail }) {
  const { t, maybe } = useI18n();
  const duration = useDuration();
  const sections = course.outline.filter((s) => s.lessons.length > 0);
  return (
    <section aria-labelledby="course-outline" className="min-w-0">
      <h2 id="course-outline" className="text-xl font-semibold">
        {t("catalog.course.whatsInside")}
      </h2>
      {sections.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-dashed border-slate-300 px-6 py-10 text-center text-slate-500 dark:border-slate-700">
          {t("catalog.course.outlineEmpty")}
        </p>
      ) : (
        // Each section one folded line with its lessons and length; the first open.
        <ol className="mt-4 space-y-2">
          {sections.map((section, si) => {
            const minutes = section.lessons.reduce((sum, l) => sum + l.minutes, 0);
            return (
              <li key={si}>
                <Fold
                  defaultOpen={si === 0}
                  title={`${si + 1}. ${section.title}`}
                  meta={`${t("catalog.lessons", { count: section.lessons.length })}${minutes > 0 ? ` · ${duration(minutes)}` : ""}`}
                >
                  <ul className="-mx-3 -my-3 divide-y divide-slate-100 dark:divide-slate-800">
                    {section.lessons.map((lesson, li) => {
                      const typeLabel = maybe(`common.types.${lesson.type}`) ?? lesson.type;
                      return (
                        <li key={li} className="flex items-center gap-3 px-5 py-3 text-sm">
                          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-700/20 dark:text-brand-100">
                            <svg
                              viewBox="0 0 20 20"
                              className="size-4"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.6"
                              aria-hidden
                            >
                              {typeIcons[lesson.type] ?? defaultIcon}
                            </svg>
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block break-words">{lesson.title}</span>
                            <span className="block text-xs text-slate-500">{typeLabel}</span>
                          </span>
                          {lesson.minutes > 0 && (
                            <span className="inline-flex shrink-0 items-center gap-1 text-xs text-slate-500 tabular-nums">
                              <ClockIcon />
                              {duration(lesson.minutes)}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </Fold>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

type Phase = "idle" | "confirming" | "processing" | "welcome";

/** Everything in the price box: register, join, buy, open, and the return from the payment page. */
function CallToAction({ course, slug }: { course: PublicCourseDetail; slug: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const { session, ready, signIn } = useAuth();
  const params = useSearchParams();
  const pathname = usePathname();
  const checkoutResult = params.get("checkout");

  const courseHref = `/courses/${course.id}`;
  const loginHref = `/login?next=${encodeURIComponent(pathname)}`;

  // Which organisation the signed-in account belongs to (the session only carries the tenant id).
  const [org, setOrg] = useState<{ token: string; slug: string | null } | null>(null);
  const [access, setAccess] = useState<CourseAccessState | null>(null);
  const [phase, setPhase] = useState<Phase>(checkoutResult === "success" ? "confirming" : "idle");
  // Consent to the organisation's emails when joining.
  const [consent, setConsent] = useState(false);
  const notice = usePrivacyNotice();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const token = session?.token ?? null;
  const sameOrg = isSameOrg(token, org, course.organisation.slug);
  // Payment on invoice, when the organisation offers it (ADR 0023).
  const payOptions = usePaymentOptions(sameOrg ? token : null);

  useEffect(() => {
    if (!token || org?.token === token) return;
    let live = true;
    api.account(token).then(
      (info) => live && setOrg({ token, slug: info.organisation?.slug ?? "" }),
      (err: unknown) => {
        if (!live) return;
        // Offline: say so. Otherwise the account isn't known here (another organisation or region).
        if ((err instanceof ApiRequestError && err.status === 0) || err instanceof TypeError) setError(errorText(err));
        else setOrg({ token, slug: null });
      },
    );
    return () => {
      live = false;
    };
  }, [token, org?.token, errorText]);

  // Access state for a signed-in member of this organisation.
  useEffect(() => {
    if (!sameOrg || !token || phase === "confirming") return;
    let live = true;
    api.courseAccess(token, course.id).then(
      (a) => live && setAccess(a),
      (err: unknown) => live && setError(errorText(err)),
    );
    return () => {
      live = false;
    };
  }, [sameOrg, token, course.id, phase, errorText]);

  // Back from a successful payment: the webhook confirms it, so wait for access to appear.
  useEffect(() => {
    if (phase !== "confirming" || !sameOrg || !token) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const started = Date.now();
    const check = async () => {
      try {
        const a = await api.courseAccess(token, course.id);
        if (!live) return;
        if (a.access) {
          setAccess(a);
          setPhase("welcome");
          return;
        }
      } catch {
        // Keep trying: a short hiccup shouldn't end the wait.
      }
      if (!live) return;
      if (Date.now() - started >= POLL_FOR_MS) setPhase("processing");
      else timer = setTimeout(check, POLL_EVERY_MS);
    };
    void check();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [phase, sameOrg, token, course.id]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  const join = () =>
    run(async () => {
      await api.enroll(token!, course.id);
      setPhase("welcome");
      setBusy(false);
    });

  if (!ready) return <Loading />;

  if (phase === "welcome") return welcomeElement(t, courseHref);

  if (phase === "confirming" && session) {
    const waiting = confirmingElement(t, org !== null, error, sameOrg);
    if (waiting) return waiting;
  }

  if (phase === "processing") return processingElement(t);

  // The page is signed in only (ADR 0282): without a session, only the way in.
  if (!session) return <SignInHint href={loginHref} />;

  if (!org) return errorOrLoading(error);

  if (!sameOrg) {
    // One account, many organisations: join this one as a learner and carry on here.
    return (
      <div className="space-y-4">
        <Note>{t("catalog.access.joinWithAccount", { organisation: course.organisation.name })}</Note>
        <OrganisationDataNotice slug={slug} of={{ course: course.id }} />
        <BookingConsent organisation={course.organisation.name} checked={consent} onChange={setConsent} />
        <Button
          className="w-full py-2.5 text-base"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const joined = await api.joinOrganisation(token!, slug, consent);
              signIn(joined);
              setOrg({ token: joined.token, slug: course.organisation.slug });
              setBusy(false);
            })
          }
        >
          {t("catalog.access.joinButton", { organisation: course.organisation.name })}
        </Button>
        <ErrorText error={error} />
      </div>
    );
  }

  if (!access) return errorOrLoading(error);

  if (access.access) return ownedElement(t, courseHref);

  return offerElement({
    t,
    course,
    slug,
    token: token!,
    cancelled: checkoutResult === "cancelled",
    external: notice?.external,
    busy,
    join,
    payOptions,
    setAccess,
    error,
  });
}
