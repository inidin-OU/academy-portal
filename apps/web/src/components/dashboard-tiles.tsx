"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { EvaluationInvitation, MyTeamOverview } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Card } from "@/components/ui";

/** Tiles of the overview (ADR 0135): what is waiting for the person now, each linking to where it is done. */

/** Course evaluations waiting for one's answer: a to-do, not a menu entry. */
export function EvaluationsTodoCard({ token }: { token: string }) {
  const { t } = useI18n();
  const [invitations, setInvitations] = useState<EvaluationInvitation[]>([]);
  useEffect(() => {
    let active = true;
    api.evaluations.mine(token).then(
      (r) => active && setInvitations(r.invitations),
      () => {},
    );
    return () => {
      active = false;
    };
  }, [token]);
  if (!invitations.length) return null;
  return (
    <Card className="space-y-3" data-testid="evaluations-todo">
      <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t("home.todo.evaluations")}</h2>
      <ul className="space-y-1.5 text-sm">
        {invitations.slice(0, 5).map((i) => (
          <li key={i.id}>
            <Link href="/evaluations" className="font-medium hover:underline">
              {i.campaign.targetTitle || i.campaign.title}
            </Link>
          </li>
        ))}
      </ul>
      <Link href="/evaluations" className="text-sm font-medium text-teal-700 hover:underline dark:text-teal-300">
        {t("home.todo.giveFeedback")} →
      </Link>
    </Card>
  );
}

/** New messages, from the organisation and the platform's team. */
export function MessagesCard({ token, organisation }: { token: string; organisation: boolean }) {
  const { t } = useI18n();
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    let active = true;
    const none = { unread: 0 };
    void Promise.all([
      organisation ? api.inboxUnread(token).catch(() => none) : none,
      api.platformMessages.unread(token).catch(() => none),
    ]).then(([a, b]) => active && setUnread(a.unread + b.unread));
    return () => {
      active = false;
    };
  }, [token, organisation]);
  if (!unread) return null;
  return (
    <Card className="flex items-center justify-between gap-3" data-testid="messages-tile">
      <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
        {t("home.messages.unread", { count: unread })}
      </p>
      <Link href="/inbox" className="text-sm font-medium text-teal-700 hover:underline dark:text-teal-300">
        {t("home.messages.open")} →
      </Link>
    </Card>
  );
}

/** For line managers: who in their team is behind with mandatory trainings. */
export function TeamStatusCard({ token }: { token: string }) {
  const { t } = useI18n();
  const [team, setTeam] = useState<MyTeamOverview | null>(null);
  useEffect(() => {
    let active = true;
    api.management.overview(token).then(
      (r) => active && setTeam(r),
      () => {},
    );
    return () => {
      active = false;
    };
  }, [token]);
  if (!team?.enabled || !team.people.length) return null;
  const behind = team.people.filter((p) =>
    p.trainings.some((x) => x.kind === "mandatory" && x.state === "overdue"),
  ).length;
  return (
    <Card className="space-y-2" data-testid="team-tile">
      <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t("management.myTeam")}</h2>
      <p className="text-sm text-slate-600 dark:text-slate-400">
        {behind ? t("home.team.behind", { count: behind }) : t("home.team.fine")}
      </p>
      <Link href="/my-team" className="text-sm font-medium text-teal-700 hover:underline dark:text-teal-300">
        {t("home.team.open")} →
      </Link>
    </Card>
  );
}
