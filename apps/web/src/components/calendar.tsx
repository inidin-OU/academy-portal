"use client";

import { useCallback, useEffect, useState } from "react";
import type { CalendarFeedCreated, MyCalendarView, OutlookCalendarView } from "@academy/contracts";
import { Badge, Button, Card, Field, Select } from "@/components/ui";
import { useFeedback } from "@/components/admin";
import { CopyBox } from "@/components/access-tokens";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { askConfirm } from "@/components/dialogs";
import { MoreHelp } from "@/components/more-help";
import { Steps } from "@/components/steps";

/** Product names, not translated. */
const OUTLOOK = "Outlook";
const GOOGLE = "Google Kalender";

/** My account → Calendar (ADR 0091): booked appointments in one's own calendar app, by subscription. */
export function CalendarCard({ token }: { token: string }) {
  const { t, dateTime } = useI18n();
  const { run, view } = useFeedback();
  const [calendar, setCalendar] = useState<MyCalendarView | null>(null);
  const [made, setMade] = useState<CalendarFeedCreated | null>(null);
  const load = useCallback(async () => setCalendar((await api.calendar.mine(token)).calendar), [token]);
  useEffect(() => {
    void run(load);
  }, [run, load]);
  if (!calendar) return view;
  const outlookLink =
    made &&
    `https://outlook.office.com/calendar/0/addfromweb?url=${encodeURIComponent(made.url)}&name=${encodeURIComponent("Academy")}`;
  const googleLink = made && `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(made.webcal)}`;
  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-semibold">{t("account.calendar.title")}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{t("account.calendar.intro")}</p>
      </div>
      {view}
      {calendar.outlook && (
        <p className="text-sm">
          <Badge tone="green">{OUTLOOK}</Badge> {t("account.calendar.outlook")}
        </p>
      )}
      {made ? (
        <div className="space-y-2">
          <p className="text-sm">{t("account.calendar.madeHint")}</p>
          <CopyBox value={made.url} label={t("account.calendar.address")} />
          <div className="flex flex-wrap gap-2">
            <a
              className="inline-flex rounded-lg bg-brand-600 px-3 py-2 text-sm font-medium text-white hover:bg-brand-700"
              href={outlookLink!}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("account.calendar.subscribe", { app: OUTLOOK })}
            </a>
            <a
              className="inline-flex rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800"
              href={googleLink!}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("account.calendar.subscribe", { app: GOOGLE })}
            </a>
            <a
              className="inline-flex rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800"
              href={made.webcal}
            >
              {t("account.calendar.other")}
            </a>
          </div>
        </div>
      ) : calendar.feed ? (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t("account.calendar.active", { date: dateTime(calendar.feed.createdAt) })}{" "}
          {calendar.feed.lastReadAt
            ? t("account.calendar.lastRead", { date: dateTime(calendar.feed.lastReadAt) })
            : t("account.calendar.neverRead")}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          variant={calendar.feed ? "secondary" : "primary"}
          onClick={async () => {
            if (calendar.feed && !(await askConfirm(t("account.calendar.replaceConfirm")))) return;
            void run(async () => {
              setMade((await api.calendar.createFeed(token)).feed);
              await load();
            });
          }}
        >
          {calendar.feed ? t("account.calendar.replace") : t("account.calendar.create")}
        </Button>
        {calendar.feed && (
          <Button
            variant="ghost"
            className="text-red-600"
            onClick={async () => {
              if (!(await askConfirm(t("account.calendar.removeConfirm")))) return;
              void run(async () => {
                await api.calendar.removeFeed(token);
                setMade(null);
                await load();
              });
            }}
          >
            {t("account.calendar.remove")}
          </Button>
        )}
      </div>
    </Card>
  );
}

/** Admin → Integrations → Outlook calendar (ADR 0091): appointments written straight into Outlook with the organisation's Entra app. */
export function OutlookCalendarPanel({ token }: { token: string }) {
  const { t, dateTime } = useI18n();
  const { run, view } = useFeedback();
  const [outlook, setOutlook] = useState<OutlookCalendarView | null>(null);
  const [connectionId, setConnectionId] = useState("");
  const show = useCallback((v: OutlookCalendarView) => {
    setOutlook(v);
    setConnectionId(v.setup?.connectionId ?? v.connections[0]?.id ?? "");
  }, []);
  useEffect(() => {
    void run(async () => show((await api.calendar.outlook(token)).outlook));
  }, [run, token, show]);
  if (!outlook) return view;
  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-semibold">{t("admin.outlook.title")}</h2>
        <p className="mt-0.5 max-w-2xl text-sm text-slate-500">{t("admin.outlook.intro")}</p>
        <MoreHelp to="outlook-calendar" />
      </div>
      {view}
      {outlook.connections.length === 0 ? (
        <p className="text-sm">{t("admin.outlook.needsMicrosoft")}</p>
      ) : (
        <>
          <Steps
            steps={[
              { text: t("admin.outlook.step1", { permission: outlook.permission }) },
              { text: t("admin.outlook.step2") },
              { text: t("admin.outlook.step3") },
            ]}
          />
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                show((await api.calendar.saveOutlook(token, { connectionId })).outlook);
                return t("admin.outlook.saved");
              });
            }}
          >
            <Field label={t("admin.outlook.connection")}>
              <Select value={connectionId} onChange={(e) => setConnectionId(e.target.value)}>
                {outlook.connections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="submit">{outlook.setup ? t("common.save") : t("admin.outlook.enable")}</Button>
          </form>
          {outlook.setup && (
            <div className="space-y-2 text-sm">
              <p>
                <Badge tone={outlook.setup.lastError ? "amber" : "green"}>
                  {outlook.setup.lastError ? t("admin.outlook.problem") : t("admin.outlook.ready")}
                </Badge>{" "}
                {outlook.setup.lastUsedAt
                  ? t("admin.outlook.lastUsed", { date: dateTime(outlook.setup.lastUsedAt) })
                  : t("admin.outlook.notUsed")}
              </p>
              {outlook.setup.lastError && (
                <p className="break-words text-xs text-slate-500">{outlook.setup.lastError}</p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  onClick={() =>
                    void run(async () => {
                      await api.calendar.testOutlook(token);
                      show((await api.calendar.outlook(token)).outlook);
                      return t("admin.outlook.tested");
                    })
                  }
                >
                  {t("admin.outlook.test")}
                </Button>
                <Button
                  variant="ghost"
                  className="text-red-600"
                  onClick={async () => {
                    if (!(await askConfirm(t("admin.outlook.removeConfirm")))) return;
                    void run(async () => {
                      await api.calendar.removeOutlook(token);
                      show((await api.calendar.outlook(token)).outlook);
                    });
                  }}
                >
                  {t("admin.outlook.remove")}
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
