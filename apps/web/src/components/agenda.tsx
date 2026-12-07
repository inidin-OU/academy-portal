"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { LiveSession, MentoringWorkspaceSummary } from "@academy/contracts";
import { Badge, Card } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

interface Agenda {
  sessions: LiveSession[];
  workspaces: MentoringWorkspaceSummary[];
  unread: number;
}

/** What's coming up for me: the next live sessions, mentoring appointments and tasks, unread messages. */
export function AgendaCard() {
  const { session } = useAuth();
  const { t, dateTime } = useI18n();
  const [agenda, setAgenda] = useState<Agenda | null>(null);

  useEffect(() => {
    if (!session) return;
    const token = session.token;
    void Promise.all([
      api.listLiveSessions(token).then(
        (r) => r.sessions,
        () => [],
      ),
      api.mentoringWorkspaces(token).then(
        (r) => r.workspaces,
        () => [],
      ),
      api.inboxUnread(token).then(
        (r) => r.unread,
        () => 0,
      ),
    ]).then(([sessions, workspaces, unread]) => {
      const now = Date.now();
      setAgenda({
        sessions: sessions
          .filter(
            (s) =>
              s.status === "live" ||
              (s.status === "scheduled" && new Date(s.scheduledStart).getTime() > now - 3600_000),
          )
          .sort((a, b) =>
            a.status === "live" ? -1 : b.status === "live" ? 1 : a.scheduledStart.localeCompare(b.scheduledStart),
          )
          .slice(0, 3),
        workspaces: workspaces.filter((w) => w.status === "active" && (w.nextSession || w.openTasks > 0)),
        unread,
      });
    });
  }, [session]);

  if (!agenda || !session) return null;
  const empty = !agenda.sessions.length && !agenda.workspaces.length && !agenda.unread;
  const other = (w: MentoringWorkspaceSummary) => (w.role === "mentee" ? w.mentor : w.mentee).name;
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold text-brand-600">{t("portal.agenda.title")}</h2>
      {empty && <p className="text-sm text-slate-500">{t("portal.agenda.nothing")}</p>}
      <ul className="space-y-2 text-sm">
        {agenda.sessions.map((s) => (
          <li key={s.id}>
            <Link
              href={`/live/${s.id}`}
              className="flex flex-wrap items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {s.status === "live" ? (
                <Badge tone="green">{t("portal.agenda.liveNow")}</Badge>
              ) : (
                <Badge tone="brand">{t("portal.agenda.live")}</Badge>
              )}
              <span className="min-w-0 flex-1 font-medium break-words">{s.title}</span>
              {s.status !== "live" && <span className="text-xs text-slate-500">{dateTime(s.scheduledStart)}</span>}
            </Link>
          </li>
        ))}
        {agenda.workspaces.map((w) => (
          <li key={w.id}>
            <Link
              href={`/mentoring/${w.id}`}
              className="flex flex-wrap items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Badge tone="amber">{t("portal.agenda.mentoring")}</Badge>
              <span className="min-w-0 flex-1 break-words">
                {w.nextSession
                  ? t("portal.agenda.nextWith", { name: other(w), date: dateTime(w.nextSession.startsAt) })
                  : t("portal.agenda.with", { name: other(w) })}
              </span>
              {w.openTasks > 0 && (
                <span className="text-xs text-slate-500">{t("portal.agenda.tasks", { count: w.openTasks })}</span>
              )}
            </Link>
          </li>
        ))}
        {agenda.unread > 0 && (
          <li>
            <Link
              href="/inbox"
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Badge>{t("nav.inbox")}</Badge>
              <span>{t("portal.agenda.unread", { count: agenda.unread })}</span>
            </Link>
          </li>
        )}
      </ul>
    </Card>
  );
}
