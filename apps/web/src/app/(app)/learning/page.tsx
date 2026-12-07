"use client";

import { Folds } from "@/components/fold";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { MyLearningOrganisation, MyVoucher } from "@academy/contracts";
import { Card, ErrorText, buttonClass } from "@/components/ui";
import {
  LearningKindFilter,
  LearningOrganisationFold,
  hasKind,
  type LearningKind,
} from "@/components/learning/organisation-fold";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { MyVouchers } from "@/components/vouchers";
import { MessagesCard } from "@/components/dashboard-tiles";
import { MyNotificationsCard } from "@/components/notifications";
import { useCompanion } from "@/components/companion-overlay";
import { MascotStill } from "@/components/mascot";
import { CompanionOrgMissing } from "@/components/companion-org-missing";
import { PlatformNotSetUp } from "@/components/platform-not-set-up";
import { useFeatures } from "@/lib/features";

/**
 * My learning at every organisation, with one platform account (ADR 0023): courses, live sessions,
 * mentoring and certificates, each under the organisation they come from. The start page of a
 * platform account. Opening something at another organisation enters it as a learner first.
 */
export default function MyLearningPage() {
  const { session, signIn } = useAuth();
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [organisations, setOrganisations] = useState<MyLearningOrganisation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [vouchers, setVouchers] = useState<MyVoucher[]>([]);
  const [kind, setKind] = useState<LearningKind>("all");
  const features = useFeatures();
  const companion = useCompanion();
  const token = session?.token;

  useEffect(() => {
    if (!token) return;
    api.myLearning(token).then(
      (r) => setOrganisations(r.organisations),
      (e) => setError(errorText(e)),
    );
    api.myVouchers(token).then(
      (r) => setVouchers(r.vouchers),
      () => setVouchers([]),
    );
  }, [token, errorText]);

  if (!session) return null;

  async function open(org: MyLearningOrganisation, key: string, to: string) {
    if (org.current) return window.location.assign(to);
    setBusy(key);
    try {
      signIn(await api.switchOrganisation(session!.token, org.slug));
      window.location.assign(to);
    } catch (e) {
      setError(errorText(e));
      setBusy(null);
    }
  }
  const has = (o: MyLearningOrganisation) => hasKind(o, "all") || o.courses.length > 0;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">{t("learn.everywhere.title")}</h1>
        <p className="mt-1 text-sm text-slate-500">{t("learn.everywhere.subtitle")}</p>
      </div>
      <ErrorText error={error} />
      {features?.aiCompanion && (
        // The way into planning with the companion (ADR 0142), for free learners too (ADR 0340).
        <Card className="flex flex-wrap items-center justify-between gap-3" data-testid="learning-what-to-learn">
          <div className="flex min-w-0 items-center gap-3">
            <MascotStill slot="pose.explaining" size={56} />
            <div className="min-w-0">
              <h2 className="font-semibold">{t("mentor.plan.ask")}</h2>
              <p className="text-sm text-slate-500">{t("mentor.scope.planIntro")}</p>
            </div>
          </div>
          <button type="button" onClick={() => companion.show("plan")} className={buttonClass("primary", "shrink-0")}>
            {t("mentor.scope.plan")}
          </button>
        </Card>
      )}
      {features?.companionNotSetUp && (
        // The companion would be theirs but the platform hasn't set up its AI: said, with a ticket to ask for it.
        <PlatformNotSetUp
          feature="companionAi"
          title={t("tickets.platformSetup.features.companionAi")}
          help="companion"
        />
      )}
      {/* Theirs, but their organisation hasn't set it up: said, with the way to its administrators. */}
      <CompanionOrgMissing reason={features?.companionOrgMissing ?? null} />
      <MessagesCard token={session.token} organisation={session.kind !== "account"} />
      {/* The person's own news, also a platform account's own (its lab projects moved, ADR 0536). */}
      <MyNotificationsCard token={session.token} />
      <MyVouchers vouchers={vouchers} />
      {!organisations ? (
        !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>
      ) : !organisations.some(has) ? (
        <Card className="space-y-3">
          <p className="flex items-center gap-3 text-sm text-slate-600 dark:text-slate-300">
            <MascotStill slot="pose.empty-box" size={56} />
            {t("learn.everywhere.empty")}
          </p>
          <Link href="/" className={buttonClass("primary")}>
            {t("learn.everywhere.findCourses")}
          </Link>
        </Card>
      ) : (
        // One folded line per organisation; the current one, or the only one, open.
        // With more than one, a row of kinds above narrows them.
        <>
          {organisations.filter(has).length > 1 && <LearningKindFilter value={kind} onChange={setKind} />}
          <Folds>
            {organisations
              .filter(has)
              .filter((o) => kind === "all" || hasKind(o, kind))
              .map((o, _i, shown) => (
                <LearningOrganisationFold
                  key={`${o.slug}:${kind}`}
                  org={o}
                  kind={kind}
                  defaultOpen={o.current || shown.length === 1 || kind !== "all"}
                  busy={busy !== null}
                  onOpen={(key, to) => void open(o, key, to)}
                  onConsent={(consent) => {
                    setOrganisations(
                      (list) => list?.map((x) => (x.slug === o.slug ? { ...x, contactConsent: consent } : x)) ?? null,
                    );
                    void api
                      .setContactConsent(session.token, consent, o.slug, locale)
                      .catch((err) => setError(errorText(err)));
                  }}
                />
              ))}
          </Folds>
        </>
      )}
      {organisations && organisations.some(has) && (
        <Link href="/" className="text-sm text-brand-600 hover:underline">
          {t("learn.everywhere.findCourses")}
        </Link>
      )}
    </div>
  );
}
