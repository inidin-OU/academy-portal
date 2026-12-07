"use client";

import { TabBar, useTab } from "@/components/tabs";
import Link from "next/link";
import { AttendanceLinks } from "@/components/live-attendance";
import { useEffect, useState } from "react";
import type { LiveSession } from "@academy/contracts";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { ErrorText, buttonClass } from "@/components/ui";
import { SessionList } from "@/components/live/session-list";
import { OpenLiveQuestions } from "@/components/live-followup";

/** The page's parts (#upcoming, #past, #cancelled, #questions). */
const PARTS = ["upcoming", "past", "cancelled", "questions"] as const;

export default function LivePage() {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [sessions, setSessions] = useState<LiveSession[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [part, setPart] = useTab(PARTS);

  useEffect(() => {
    if (!session) return;
    api
      .listLiveSessions(session.token)
      .then((r) => setSessions(r.sessions))
      .catch((e) => setError(errorText(e)));
  }, [session, errorText]);

  if (!session) return null;
  // Now and upcoming first (the part most people look for), past and cancelled each on their own.
  const groups = [
    {
      id: "upcoming" as const,
      title: t("live.parts.upcoming"),
      items: sessions?.filter((s) => s.status === "live" || s.status === "scheduled") ?? [],
    },
    { id: "past" as const, title: t("live.groups.past"), items: sessions?.filter((s) => s.status === "ended") ?? [] },
    {
      id: "cancelled" as const,
      title: t("live.groups.cancelled"),
      items: sessions?.filter((s) => s.status === "cancelled") ?? [],
    },
  ];

  const teaches = can(session.user, "teach");
  const shown = groups.find((g) => g.id === part) ?? groups[0]!;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{t("live.title")}</h1>
          <p className="mt-1 text-sm text-slate-500">{t("live.subtitle")}</p>
        </div>
        {/* The page's actions in its heading (no side column). */}
        <div className="flex flex-wrap gap-2">
          {teaches && (
            <Link href="/live/new" className={buttonClass("primary")} title={t("live.wizard.cta")}>
              {t("live.wizard.open")}
            </Link>
          )}
          <Link className={buttonClass("secondary")} href="/live/waitlist">
            {t("logistics.myQueue")}
          </Link>
          {(teaches || can(session.user, "manageOrg")) && (
            <Link className={buttonClass("secondary")} href="/live/resources">
              {t("logistics.resources")}
            </Link>
          )}
        </div>
      </div>
      <ErrorText error={error} />
      <TabBar
        tabs={[
          ...groups.map((g) => ({ id: g.id, label: `${g.title} (${g.items.length})` })),
          ...(teaches ? [{ id: "questions" as const, label: t("live.parts.questions") }] : []),
        ]}
        value={part === "questions" && teaches ? "questions" : shown.id}
        onChange={setPart}
        label={t("live.title")}
      />
      {part === "questions" && teaches ? (
        <OpenLiveQuestions />
      ) : (
        <SessionList
          key={shown.id}
          items={shown.items}
          empty={
            sessions?.length === 0
              ? `${t("live.empty")} ${teaches ? t("live.emptyTeacher") : ""}`
              : t("live.parts.none")
          }
        />
      )}
      <AttendanceLinks />
    </div>
  );
}
