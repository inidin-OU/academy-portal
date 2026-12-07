"use client";

// A public event of an organisation: the session, its organiser, and the call to action (register, book, join).
import Link from "next/link";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import type { PublicLiveEventDetail } from "@academy/contracts";
import { PriceTag, PublicMessage, PublicShell, Spinner, isPaid, useDocumentTitle } from "@/components/catalog";
import { buttonClass } from "@/components/ui";
import { api, ApiRequestError } from "@/lib/api";
import { OrganisationDataNotice } from "@/components/organisation-data-notice";
import { usePrivacyNotice } from "@/lib/privacy-notices";
import { usePaymentOptions } from "@/components/pay-on-invoice";
import { SellerNotice } from "@/components/seller-notice";
import { useAuth } from "@/lib/auth";
import { SeriesDates } from "@/components/events/series-dates";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import {
  Note,
  endedElement,
  holdElement,
  joinElement,
  registerElement,
  registeredElement,
} from "./_parts/call-to-action-parts";

/** A public event of an organisation, with its call to action. */
export default function PublicEventPage() {
  return (
    <Suspense fallback={null}>
      <EventPage />
    </Suspense>
  );
}

function EventPage() {
  const { slug: rawSlug, id } = useParams<{ slug: string; id: string }>();
  const slug = decodeURIComponent(rawSlug);
  const invite = useSearchParams().get("invite");
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [event, setEvent] = useState<PublicLiveEventDetail | null>(null);
  const [error, setError] = useState<{ notFound: boolean; text: string } | null>(null);
  // Counts registrations and cancellations here: the event is read again, so the free places stay current.
  const [changes, setChanges] = useState(0);
  // Signed in (ADR 0337): the page sits behind the sign-in, its data too.
  const token = useAuth().session?.token ?? null;

  useEffect(() => {
    if (!token) return;
    let live = true;
    api.publicEvent(token, slug, id, invite).then(
      (e) => live && setEvent(e),
      (err: unknown) =>
        live && setError({ notFound: err instanceof ApiRequestError && err.status === 404, text: errorText(err) }),
    );
    return () => {
      live = false;
    };
  }, [slug, id, invite, token, changes, errorText]);

  useDocumentTitle(event ? `${event.title} · ${event.organisation.name}` : null);
  const catalogHref = `/o/${encodeURIComponent(slug)}`;

  if (!event) {
    return (
      <PublicShell homeHref={catalogHref}>
        {error ? (
          <PublicMessage
            action={
              <Link href={catalogHref} className={buttonClass("secondary")}>
                {t("catalog.course.back")}
              </Link>
            }
          >
            {error.notFound ? t("catalog.events.notFound") : error.text}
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
    <PublicShell organisation={event.organisation} homeHref={catalogHref}>
      <section className="border-b border-slate-200 bg-gradient-to-b from-brand-50 to-white dark:border-slate-800 dark:from-slate-900 dark:to-slate-950">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
          {!event.inviteOnly && (
            <Link
              href={catalogHref}
              className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:underline dark:text-brand-100"
            >
              <span aria-hidden>←</span> {t("catalog.course.back")}
            </Link>
          )}
          <p className="mt-4 text-sm font-semibold text-teal-600">{t("catalog.events.kicker")}</p>
          <h1 className="mt-2 max-w-3xl text-3xl font-bold tracking-tight break-words sm:text-4xl">{event.title}</h1>
          <p className="mt-4 text-lg text-slate-600 dark:text-slate-400">
            {dateTime(event.scheduledStart)} ·{" "}
            {t("catalog.events.meta", { minutes: event.durationMinutes, host: event.hostName })}
          </p>
        </div>
      </section>
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <aside className="lg:sticky lg:top-20 lg:order-last">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4">
              <PriceTag course={event} large />
            </div>
            <CallToAction event={event} slug={slug} invite={invite} onChange={() => setChanges((n) => n + 1)} />
            {/* Booking shows who sells in its window, right above the order button (P16). */}
            {(!isPaid(event) || !event.payments) && (
              <SellerNotice
                of="session"
                paid={isPaid(event)}
                seller={event.seller}
                organisation={event.organisation.name}
                slug={slug}
                legal={event.legal}
                online={event.kind === "online"}
              />
            )}
          </div>
        </aside>
        <section className="min-w-0 space-y-4">
          <h2 className="text-xl font-semibold">{t("catalog.events.about")}</h2>
          {event.description ? (
            <p className="whitespace-pre-line text-slate-700 dark:text-slate-300">{event.description}</p>
          ) : (
            <p className="text-slate-500">{t("catalog.events.noDescription")}</p>
          )}
          <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
            <dt className="text-slate-500">{t("catalog.events.when")}</dt>
            <dd>{dateTime(event.scheduledStart)}</dd>
            <dt>{t("live.attendance.location")}</dt>
            <dd>{event.location || t("live.attendance.online")}</dd>
            <dt className="text-slate-500">{t("catalog.events.duration")}</dt>
            <dd>{t("catalog.events.minutes", { count: event.durationMinutes })}</dd>
            <dt className="text-slate-500">{t("catalog.events.host")}</dt>
            <dd>{event.hostName}</dd>
            {event.courseTitle && (
              <>
                <dt className="text-slate-500">{t("catalog.events.course")}</dt>
                <dd>{event.courseTitle}</dd>
              </>
            )}
            {event.seatsLeft !== null && (
              <>
                <dt className="text-slate-500">{t("catalog.events.places")}</dt>
                <dd>
                  {event.seatsLeft > 0
                    ? t("catalog.events.seatsLeft", { count: event.seatsLeft })
                    : t("catalog.events.full")}
                </dd>
              </>
            )}
          </dl>
          <SeriesDates event={event} />
          {event.recordedAutomatically && event.status !== "ended" && (
            <p className="text-sm font-medium text-[#c2412f]">{t("catalog.events.recorded")}</p>
          )}
          <p className="text-xs text-slate-500">{t("catalog.events.privacy")}</p>
        </section>
      </div>
    </PublicShell>
  );
}

/** Whether the account signed in is the one in the event's organisation (`org`, read for this token). */
const isSameOrg = (token: string | null, org: { token: string; slug: string | null } | null, slug: string) =>
  token !== null && org?.token === token && org.slug === slug;

/** Register (new account, or oneself when signed in), or open the session once registered. */
function CallToAction({
  event,
  slug,
  invite,
  onChange,
}: {
  event: PublicLiveEventDetail;
  slug: string;
  invite: string | null;
  onChange: () => void;
}) {
  const { t, zone } = useI18n();
  const errorText = useErrorText();
  const { session, ready, signIn } = useAuth();
  const notice = usePrivacyNotice();
  const pathname = usePathname();
  const checkout = useSearchParams().get("checkout");
  const paid = isPaid(event);
  const [confirming, setConfirming] = useState(checkout === "success");
  const query = invite ? `?invite=${encodeURIComponent(invite)}` : "";
  const loginHref = `/login?next=${encodeURIComponent(pathname + query)}`;
  const roomHref = `/live/${event.id}`;
  const token = session?.token ?? null;
  const [org, setOrg] = useState<{ token: string; slug: string | null } | null>(null);
  const [registered, setRegistered] = useState<boolean | null>(null);
  // Registered or no longer, by what was done here: the page reads the event again.
  const changed = (now: boolean) => {
    setRegistered(now);
    onChange();
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Consent to the organisation's emails when joining.
  const [consent, setConsent] = useState(false);
  const sameOrg = isSameOrg(token, org, event.organisation.slug);
  // Payment on invoice, when the organisation offers it (ADR 0023).
  const payOptions = usePaymentOptions(sameOrg ? token : null);

  useEffect(() => {
    if (!token || org?.token === token) return;
    api.account(token).then(
      (a) => setOrg({ token, slug: a.organisation?.slug ?? "" }),
      () => setOrg({ token, slug: null }),
    );
  }, [token, org?.token]);
  // Whether I'm registered already; back from paying, wait until the payment is confirmed.
  useEffect(() => {
    if (!sameOrg || !token) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const started = Date.now();
    const check = async () => {
      const r = await api.liveRegistration(token, event.id).catch(() => ({ registered: false }));
      if (!live) return;
      if (r.registered && confirming) changed(true);
      else setRegistered(r.registered);
      if (r.registered || !confirming) return setConfirming(false);
      if (Date.now() - started < 60_000) timer = setTimeout(check, 2000);
      else setConfirming(false);
    };
    void check();
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- confirming only ever turns false (the check itself ends it), which must not start another check; changed is a new function each render that only sets state and bumps the parent's counter.
  }, [sameOrg, token, event.id]);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (!ready) return <Spinner className="mx-auto text-brand-600" />;
  if (event.status === "cancelled") return <Note>{t("catalog.events.cancelled")}</Note>;
  if (event.status === "ended") return endedElement(t, { event, sameOrg, token, loginHref });

  if (registered) {
    return registeredElement(t, {
      event,
      roomHref,
      busy,
      error,
      onCancel: () =>
        void act(async () => {
          await api.cancelLiveRegistration(token!, event.id);
          changed(false);
        }),
    });
  }

  const held = holdElement(t, { event, confirming, signedIn: !!session, paid });
  if (held) return held;
  const full = event.seatsLeft === 0;

  // The page is signed in only (ADR 0282): without a session, only the way in.
  if (!session) {
    return (
      <Link href={loginHref} className={buttonClass("primary", "w-full py-2.5 text-base")}>
        {t("catalog.register.signIn")}
      </Link>
    );
  }

  if (!org || (sameOrg && registered === null)) return <Spinner className="mx-auto text-brand-600" />;
  if (!sameOrg) {
    // One account, many organisations: join this one as a learner and carry on here.
    return joinElement(t, {
      event,
      slug,
      invite,
      consent,
      setConsent,
      busy,
      error,
      onJoin: () =>
        void act(async () => {
          const joined = await api.joinOrganisation(token!, slug, consent);
          signIn(joined);
          setOrg({ token: joined.token, slug: event.organisation.slug });
        }),
    });
  }
  // Free: register here. Paid: book in a window (P16), with everything the law asks for above its order buttons.
  const register = () =>
    void act(async () => {
      await api.registerForLiveSession(token!, event.id, {
        ...(invite ? { invite } : {}),
        // The zone the confirmation mail names its times in: the viewer's (ADR 0535 addendum Z6).
        timeZone: zone,
      });
      changed(true);
    });
  const dataNotice = notice?.external && (
    <OrganisationDataNotice slug={slug} of={{ event: event.id, ...(invite ? { invite } : {}) }} />
  );
  return registerElement(t, {
    event,
    slug,
    token: token!,
    invite,
    full,
    paid,
    busy,
    error,
    checkout,
    payOptions,
    dataNotice,
    register,
    changed,
  });
}
