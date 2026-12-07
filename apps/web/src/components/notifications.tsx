"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  topics,
  type NotificationSettingsView,
  type NotificationView,
  type NotificationsList,
} from "@academy/contracts";
import { Badge, Card } from "@/components/ui";
import { useFeedback } from "@/components/admin";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useTopic } from "@/lib/realtime";

const VERDICT_TONE = { passed: "green", failed: "amber", returned: "amber" } as const;

/**
 * Home: the person's own news (ADR 0425), for now graded submissions and lab tasks. Each entry leads
 * to its lesson or task and counts as read once opened. Shown only when there is something.
 */
export function MyNotificationsCard({ token }: { token: string }) {
  const { session } = useAuth();
  const { t, dateTime } = useI18n();
  const [list, setList] = useState<NotificationsList | null>(null);
  const load = useCallback(() => {
    api.notifications.list(token).then(setList, () => {});
  }, [token]);
  useEffect(load, [load]);
  useTopic(
    session && session.kind !== "account" ? topics.user(session.user.tenantId, session.user.id) : null,
    (data) => {
      if ((data as { kind?: string } | null)?.kind === "notification") load();
    },
  );
  if (!list?.notifications.length) return null;
  const read = (ids?: string[]) => void api.notifications.read(token, ids).then(load, () => {});
  const shown = list.notifications.slice(0, 8);

  return (
    <Card className="space-y-3" data-testid="notifications-tile">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t("home.news.title")}</h2>
        {list.unread > 0 && (
          <button
            type="button"
            onClick={() => read()}
            className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-300"
          >
            {t("home.news.markAllRead")}
          </button>
        )}
      </div>
      <ul className="space-y-2">
        {shown.map((n) => (
          <li key={n.id}>
            <NotificationRow n={n} when={dateTime(n.createdAt)} onOpen={() => !n.readAt && read([n.id])} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Each kind's line in the news. */
const NEWS = {
  submission_graded: "home.news.graded",
  lab_submission_graded: "home.news.labGraded",
  lab_environment_moved: "home.news.labMoved",
  lab_image_security: "home.news.labSecurity",
} as const;

function NotificationRow({ n, when, onOpen }: { n: NotificationView; when: string; onOpen: () => void }) {
  const { t } = useI18n();
  const what = t(NEWS[n.kind], { title: n.title });
  return (
    <Link href={n.path} onClick={onOpen} className="block rounded-lg p-2 hover:bg-slate-50 dark:hover:bg-slate-800/60">
      <p
        className={`text-sm ${n.readAt ? "text-slate-600 dark:text-slate-400" : "font-semibold text-slate-800 dark:text-slate-100"}`}
      >
        {!n.readAt && <span className="sr-only">{t("home.news.unread")} </span>}
        {what} {n.verdict && <Badge tone={VERDICT_TONE[n.verdict]}>{t(`home.news.verdict.${n.verdict}`)}</Badge>}
      </p>
      <p className="text-xs text-slate-500">{[n.courseTitle, when].filter(Boolean).join(" · ")}</p>
    </Link>
  );
}

/** Account → Notifications: whether a grade also comes by email (on unless switched off). */
export function NotificationMailCard({ token }: { token: string }) {
  const { t } = useI18n();
  const { run, view } = useFeedback();
  const [settings, setSettings] = useState<NotificationSettingsView | null>(null);
  useEffect(() => {
    void run(async () => setSettings(await api.notifications.settings(token)));
  }, [run, token]);
  if (!settings) return null;
  const on = settings.email.submission_graded;
  return (
    <Card className="space-y-3" data-testid="notification-mail">
      <h2 className="font-semibold">{t("account.notificationMail.title")}</h2>
      <p className="text-sm text-slate-500">{t("account.notificationMail.intro")}</p>
      {view}
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={on}
          onChange={(e) => {
            const email = e.target.checked;
            void run(async () => {
              setSettings(await api.notifications.saveSettings(token, { email: { submission_graded: email } }));
              return t("account.notificationMail.saved");
            });
          }}
        />
        <span>{t("account.notificationMail.graded")}</span>
      </label>
    </Card>
  );
}
