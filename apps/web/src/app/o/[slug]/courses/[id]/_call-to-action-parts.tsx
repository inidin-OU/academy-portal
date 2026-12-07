"use client";
/**
 * The price box's views without state (the public course page's call to action): the welcome after buying or
 * joining, the wait for the payment's confirmation, the payment still processing, already owned, and the offer to
 * join or buy. `course-page.tsx` holds the state and picks the view.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import type { CourseAccessState, PublicCourseDetail } from "@academy/contracts";
import { isPaid, Spinner } from "@/components/catalog";
import { Button, ErrorText, buttonClass } from "@/components/ui";
import { OrganisationDataNotice } from "@/components/organisation-data-notice";
import { usePaymentOptions } from "@/components/pay-on-invoice";
import { CourseCheckout } from "@/components/checkout/course-checkout";
import { useI18n } from "@/lib/i18n";
import { MascotProvider, MascotStill } from "@/components/mascot";

type T = ReturnType<typeof useI18n>["t"];

/** A short status line in the price box. */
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

/** The spinner while the price box waits. */
export function Loading() {
  const { t } = useI18n();
  return (
    <div className="flex justify-center py-3 text-brand-600">
      <Spinner />
      <span className="sr-only">{t("catalog.loading")}</span>
    </div>
  );
}

/** Without a session: only the way in (ADR 0282). */
export function SignInHint({ href }: { href: string }) {
  const { t } = useI18n();
  return (
    <p className="text-center text-sm text-slate-500">
      {t("catalog.register.haveAccount")}{" "}
      <Link href={href} className="font-medium text-brand-600 hover:underline dark:text-brand-100">
        {t("catalog.register.signIn")}
      </Link>
    </p>
  );
}

/** Whether the signed-in account (its `token`) is known to belong to the course's organisation. */
export function isSameOrg(
  token: string | null,
  org: { token: string; slug: string | null } | null,
  courseOrgSlug: string,
): boolean {
  return token !== null && org?.token === token && org.slug === courseOrgSlug;
}

/** A load error, or the spinner while it still loads. */
export function errorOrLoading(error: string | null) {
  return error ? <ErrorText error={error} /> : <Loading />;
}

/** Bought or joined: the welcome with the way into the course. */
export function welcomeElement(t: T, courseHref: string) {
  return (
    <div className="space-y-4">
      <div
        className="flex items-center gap-4 rounded-xl bg-emerald-50 p-4 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
        role="status"
      >
        {/* Bought and in: the AI's figure cheers (ADR 0368); this page is outside the portal's frame, so it asks for the set itself. */}
        <MascotProvider>
          <MascotStill slot="pose.done" size={64} />
        </MascotProvider>
        <div className="min-w-0">
          <p className="text-lg font-semibold">{t("catalog.access.welcomeTitle")}</p>
          <p className="mt-1 text-sm">{t("catalog.access.welcomeText")}</p>
        </div>
      </div>
      <Link href={courseHref} className={buttonClass("primary", "w-full py-2.5 text-base")}>
        {t("catalog.access.start")}
      </Link>
    </div>
  );
}

/**
 * Back from a successful payment: the spinner while the account is not known yet, the wait for the webhook for a
 * member of the organisation, otherwise null (the box goes on as usual).
 */
export function confirmingElement(t: T, hasOrg: boolean, error: string | null, sameOrg: boolean) {
  if (!hasOrg && !error) return <Loading />;
  if (!sameOrg) return null;
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-xl bg-brand-50 p-4 text-brand-700 dark:bg-brand-700/20 dark:text-brand-100"
    >
      <Spinner className="mt-0.5 shrink-0" />
      <div>
        <p className="font-semibold">{t("catalog.access.confirming")}</p>
        <p className="mt-1 text-sm opacity-90">{t("catalog.access.confirmingHint")}</p>
      </div>
    </div>
  );
}

/** The payment took longer than the wait: it is still being processed, go home meanwhile. */
export function processingElement(t: T) {
  return (
    <div className="space-y-4">
      <div role="status" className="rounded-xl bg-amber-50 p-4 text-amber-900 dark:bg-amber-950 dark:text-amber-200">
        <p className="font-semibold">{t("catalog.access.processingTitle")}</p>
        <p className="mt-1 text-sm">{t("catalog.access.processingText")}</p>
      </div>
      <Link href="/home" className={buttonClass("secondary", "w-full")}>
        {t("catalog.access.goHome")}
      </Link>
    </div>
  );
}

/** The learner already has the course: open it. */
export function ownedElement(t: T, courseHref: string) {
  return (
    <div className="space-y-4">
      <Note tone="green">{t("catalog.access.youHaveIt")}</Note>
      <Link href={courseHref} className={buttonClass("primary", "w-full py-2.5 text-base")}>
        {t("catalog.access.open")}
      </Link>
    </div>
  );
}

/** What the offer view needs from the price box's state. */
export type OfferProps = {
  t: T;
  course: PublicCourseDetail;
  slug: string;
  /** The member's session token (the offer only shows signed in). */
  token: string;
  /** Back from the payment page after cancelling. */
  cancelled: boolean;
  /** Whether the organisation is external to the platform (its data notice shows before a free enrolment). */
  external: boolean | undefined;
  busy: boolean;
  join: () => void;
  payOptions: ReturnType<typeof usePaymentOptions>;
  setAccess: (access: CourseAccessState) => void;
  error: string | null;
};

/** A member without access: join a free course, or buy a paid one in the checkout window. */
export function offerElement({
  t,
  course,
  slug,
  token,
  cancelled,
  external,
  busy,
  join,
  payOptions,
  setAccess,
  error,
}: OfferProps) {
  const paid = isPaid(course);
  const blocked = paid && !course.payments;
  return (
    <div className="space-y-4">
      {cancelled && <Note>{t("catalog.access.cancelled")}</Note>}
      {/* A free learner, before enrolling: what the organisation receives (ADR 0312); before buying it is in the window. */}
      {!paid && external && <OrganisationDataNotice slug={slug} of={{ course: course.id }} />}
      {!paid ? (
        <Button className="w-full py-2.5 text-base" disabled={busy} onClick={join}>
          {busy ? t("catalog.access.joining") : t("catalog.access.join")}
        </Button>
      ) : blocked ? (
        <Note tone="amber">{t("catalog.access.paymentsUnavailable", { organisation: course.organisation.name })}</Note>
      ) : (
        <>
          {/* Buying happens in a window (P16): the page keeps the price and this button. */}
          <CourseCheckout course={course} slug={slug} token={token} payOptions={payOptions} onAccess={setAccess} />
        </>
      )}
      <ErrorText error={error} />
    </div>
  );
}
