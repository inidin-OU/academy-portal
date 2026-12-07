"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { CourseSummary } from "@academy/contracts";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { ActivityFeed } from "@/components/activity-feed";
import { MyNotificationsCard } from "@/components/notifications";
import { EvaluationInvitationsCard } from "@/components/evaluation-invitations";
import { AgendaCard } from "@/components/agenda";
import { TodayPlanCard } from "@/components/adaptive";
import { MyBadgesCard } from "@/components/badges";
import { MyTrainingsCard } from "@/components/teams";
import { EvaluationsTodoCard, MessagesCard, TeamStatusCard } from "@/components/dashboard-tiles";
import { ContinueLearning } from "@/components/continue-learning";
import { GettingStarted } from "@/components/getting-started";
import { OrganisationTodosNotice } from "@/components/organisation-todos";
import { buttonClass, Card, ErrorText } from "@/components/ui";
import { useFeatures } from "@/lib/features";
import { DemandCard } from "@/components/demand-card";
import { useCompanion } from "@/components/companion-overlay";
import { MascotStill } from "@/components/mascot";
import { CompanionOrgMissing } from "@/components/companion-org-missing";
import { PlatformNotSetUp } from "@/components/platform-not-set-up";

export default function HomePage() {
  const { session } = useAuth();
  const { t } = useI18n();
  const features = useFeatures();
  const companion = useCompanion();
  const errorText = useErrorText();
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!session) return;
    api
      .listCourses(session.token)
      .then((r) => setCourses(r.courses.filter((c) => c.status === "published")))
      .catch((e) => setError(errorText(e)));
  }, [session, errorText]);

  useEffect(load, [load]);

  if (!session) return null;
  const firstName = session.user.name.split(" ")[0] ?? session.user.name;
  const staff = can(session.user, "teach");

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_320px]">
      <section className="min-w-0 space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">
            {t("home.welcomeBack", { name: firstName })}
          </h1>
          <p className="mt-1.5 text-slate-500">{t("home.subtitle")}</p>
        </div>
        <ErrorText error={error} />
        {can(session.user, "manageOrg") && <OrganisationTodosNotice token={session.token} className="" />}
        {staff && <GettingStarted />}
        <TodayPlanCard />
        {features?.aiCompanion && (
          // The way into planning with the companion (ADR 0142).
          <Card className="flex flex-wrap items-center justify-between gap-3" data-testid="home-what-to-learn">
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
        <div>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-bold tracking-tight text-brand-600">{t("home.coursesTitle")}</h2>
            <Link href="/my-courses" className="text-sm font-medium text-teal-700 hover:underline dark:text-teal-300">
              {t("nav.myCourses")} →
            </Link>
          </div>
          {courses === null ? (
            <p className="text-sm text-slate-500">{t("common.loading")}</p>
          ) : courses.length === 0 ? (
            <Card>
              <p className="text-sm text-slate-500">{staff ? t("home.noCoursesStaff") : t("home.noCoursesLearner")}</p>
            </Card>
          ) : (
            <ContinueLearning token={session.token} courses={courses} />
          )}
        </div>
      </section>
      <aside className="min-w-0 space-y-6">
        <MessagesCard token={session.token} organisation />
        <MyNotificationsCard token={session.token} />
        {staff && <DemandCard token={session.token} />}
        <AgendaCard />
        <EvaluationsTodoCard token={session.token} />
        <MyTrainingsCard token={session.token} />
        <TeamStatusCard token={session.token} />
        <EvaluationInvitationsCard token={session.token} />
        <MyBadgesCard token={session.token} tenantId={session.user.tenantId} userId={session.user.id} />
        <ActivityFeed tenantId={session.user.tenantId} onItem={(i) => i.type === "course.published" && load()} />
      </aside>
    </div>
  );
}
