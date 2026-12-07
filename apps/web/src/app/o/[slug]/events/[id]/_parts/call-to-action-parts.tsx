// The call to action of a public event's page (o/[slug]/events/[id]/page.tsx): what an ended or registered
// session shows, what holds a booking back, joining the organisation, and registering or booking.
import Link from "next/link";
import type { ReactNode } from "react";
import type { PublicLiveEventDetail } from "@academy/contracts";
import { BookingConsent } from "@/components/booking-consent";
import { Spinner } from "@/components/catalog";
import { SessionCheckout } from "@/components/checkout/session-checkout";
import { WaitlistPanel } from "@/components/live-logistics";
import { RecordingPlayer } from "@/components/live-recording";
import { OrganisationDataNotice } from "@/components/organisation-data-notice";
import type { usePaymentOptions } from "@/components/pay-on-invoice";
import { Button, ErrorText, buttonClass } from "@/components/ui";
import type { I18n } from "@/lib/i18n";

/** A short status note in a soft colour. */
export function Note({ children, tone = "slate" }: { children: ReactNode; tone?: "slate" | "green" | "amber" }) {
  const tones = {
    slate: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
    green: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
    amber: "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  };
  return (
    <div role="status" className={`rounded-lg px-3 py-2 text-sm ${tones[tone]}`}>
      {children}
    </div>
  );
}

/** What may hold a booking back: a payment still being confirmed, no seats left, or no way to pay. */
interface Hold {
  event: PublicLiveEventDetail;
  confirming: boolean;
  signedIn: boolean;
  paid: boolean;
}

/** Back from paying: wait for the confirmation; else full (without a waitlist) or paid without payments; or null. */
export function holdElement(t: I18n["t"], { event, confirming, signedIn, paid }: Hold) {
  if (confirming && signedIn) {
    return (
      <div
        role="status"
        className="flex items-start gap-3 rounded-xl bg-brand-50 p-4 text-brand-700 dark:bg-brand-700/20 dark:text-brand-100"
      >
        <Spinner className="mt-0.5 shrink-0" />
        <p className="font-semibold">{t("catalog.access.confirming")}</p>
      </div>
    );
  }
  const full = event.seatsLeft === 0;
  if (full && !event.waitlistEnabled) return <Note tone="amber">{t("catalog.events.full")}</Note>;
  if (paid && !event.payments && !full)
    return (
      <Note tone="amber">{t("catalog.events.paymentsUnavailable", { organisation: event.organisation.name })}</Note>
    );
  return null;
}

/** What an ended session shows: a recording to whoever may see it, else that it ended (and how to sign in). */
interface Ended {
  event: PublicLiveEventDetail;
  sameOrg: boolean;
  token: string | null;
  loginHref: string;
}

/** An ended session: its replay for members of its organisation, else that it ended and the way to sign in. */
export function endedElement(t: I18n["t"], { event, sameOrg, token, loginHref }: Ended) {
  if (!event.replay) return <Note>{t("catalog.events.ended")}</Note>;
  return sameOrg && token ? (
    <div className="space-y-2">
      <p className="text-sm font-medium">{t("catalog.events.replay")}</p>
      <RecordingPlayer token={token} sessionId={event.id} title={event.title} />
    </div>
  ) : (
    <div className="space-y-3">
      <Note>{t("catalog.events.ended")}</Note>
      <Link href={loginHref} className={buttonClass("secondary", "w-full py-2.5")}>
        {t("catalog.events.replaySignIn")}
      </Link>
    </div>
  );
}

/** What a registered person sees: the session, the room's address, whether busy, an error, and cancelling. */
interface Registered {
  event: PublicLiveEventDetail;
  roomHref: string;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
}

/** Registered: the way into the room (join now while it runs) and cancelling the registration. */
export function registeredElement(t: I18n["t"], { event, roomHref, busy, error, onCancel }: Registered) {
  return (
    <div className="space-y-4">
      <Note tone="green">{t("catalog.events.registered")}</Note>
      <Link href={roomHref} className={buttonClass("primary", "w-full py-2.5 text-base")}>
        {event.status === "live" ? t("catalog.events.joinNow") : t("catalog.events.openRoom")}
      </Link>
      <button
        type="button"
        disabled={busy}
        className="w-full text-center text-sm text-slate-500 hover:underline"
        onClick={onCancel}
      >
        {t("catalog.events.cancel")}
      </button>
      <ErrorText error={error} />
    </div>
  );
}

/** What joining the session's organisation needs: the session, its slug and invite, consent, and joining. */
interface Join {
  event: PublicLiveEventDetail;
  slug: string;
  invite: string | null;
  consent: boolean;
  setConsent: (on: boolean) => void;
  busy: boolean;
  error: string | null;
  onJoin: () => void;
}

/** Signed in elsewhere: join the session's organisation as a learner (with its data notice and consent). */
export function joinElement(t: I18n["t"], { event, slug, invite, consent, setConsent, busy, error, onJoin }: Join) {
  return (
    <div className="space-y-4">
      <Note>{t("catalog.access.joinWithAccount", { organisation: event.organisation.name })}</Note>
      <OrganisationDataNotice slug={slug} of={{ event: event.id, ...(invite ? { invite } : {}) }} />
      <BookingConsent organisation={event.organisation.name} checked={consent} onChange={setConsent} />
      <Button className="w-full py-2.5 text-base" disabled={busy} onClick={onJoin}>
        {t("catalog.access.joinButton", { organisation: event.organisation.name })}
      </Button>
      {error && <ErrorText error={error} />}
    </div>
  );
}

/** What registering needs: the session and the person, seats and price, the checkout state, and the actions. */
interface Register {
  event: PublicLiveEventDetail;
  slug: string;
  token: string;
  invite: string | null;
  full: boolean;
  paid: boolean;
  busy: boolean;
  error: string | null;
  checkout: string | null;
  payOptions: ReturnType<typeof usePaymentOptions>;
  dataNotice: ReactNode;
  register: () => void;
  changed: (now: boolean) => void;
}

/** A member not registered yet: the waitlist, registering (free) or booking (paid), and a cancelled checkout. */
export function registerElement(t: I18n["t"], r: Register) {
  const { event, slug, token, invite, full, paid, busy, error, checkout, payOptions, dataNotice, register, changed } =
    r;
  return (
    <div className="space-y-4">
      {event.waitlistEnabled && <WaitlistPanel token={token} id={event.id} invite={invite} onChange={changed} />}
      {!full && !paid && (
        <>
          {/* A free learner, before registering: what the organisation receives (ADR 0312). */}
          {dataNotice}
          <Button className="w-full py-2.5 text-base" disabled={busy} onClick={register}>
            {t("catalog.events.register")}
          </Button>
        </>
      )}
      {!full && paid && (
        <SessionCheckout
          event={event}
          slug={slug}
          token={token}
          invite={invite}
          payOptions={payOptions}
          onRegistered={() => changed(true)}
        />
      )}
      {checkout === "cancelled" && <Note>{t("catalog.access.cancelled")}</Note>}
      <ErrorText error={error} />
    </div>
  );
}
