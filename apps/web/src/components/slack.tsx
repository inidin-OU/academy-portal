"use client";

import { useCallback, useEffect, useEffectEvent, useState } from "react";
import type { DeliveryChannel, MyDeliveryView, SlackInstallView } from "@academy/contracts";
import { Badge, Button, Card, Select } from "@/components/ui";
import { useFeedback } from "@/components/admin";
import { api } from "@/lib/api";
import { useI18n, useLanguageReady } from "@/lib/i18n";
import { askConfirm } from "@/components/dialogs";
import { MoreHelp } from "@/components/more-help";
import { PlatformNotSetUp } from "@/components/platform-not-set-up";

/** Product names, not translated. */
const SLACK = "Slack";
const TEAMS = "Microsoft Teams";

/** Admin → Integrations: install the platform's Slack app into the organisation's workspace. */
export function SlackOrgPanel({ token }: { token: string }) {
  const { t, dateTime } = useI18n();
  const { run, view } = useFeedback();
  const [slack, setSlack] = useState<SlackInstallView | null>(null);
  const load = useCallback(async () => setSlack((await api.slack.org(token)).slack), [token]);
  useEffect(() => {
    void run(load);
  }, [run, load]);
  // Back from Slack's page: said once, in the admin's language (it loads just after the page opens).
  const languageReady = useLanguageReady();
  const showResult = useEffectEvent((result: string) => {
    void run(async () => {
      if (result !== "installed")
        throw new Error(t(result === "cancelled" ? "admin.slack.cancelled" : "admin.slack.failed"));
      return t("admin.slack.installedNow");
    });
  });
  useEffect(() => {
    if (!languageReady) return;
    const result = new URLSearchParams(window.location.search).get("slack");
    if (result) showResult(result);
  }, [languageReady]);
  if (!slack) return null;
  // The platform has no Slack app yet: say so and let the administrator ask for it.
  if (!slack.available) return <PlatformNotSetUp feature="slack" title={SLACK} help="slack" />;
  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-semibold">{SLACK}</h2>
        <p className="mt-0.5 max-w-2xl text-sm text-slate-500">{t("admin.slack.intro")}</p>
        <MoreHelp to="slack" />
      </div>
      {view}
      {slack.installed ? (
        <div className="space-y-3 text-sm">
          <p>
            <Badge tone="green">{t("admin.slack.installed")}</Badge> {slack.installed.teamName} ·{" "}
            {dateTime(slack.installed.installedAt)}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={() =>
                void run(async () => {
                  await api.slack.test(token);
                  return t("admin.slack.tested");
                })
              }
            >
              {t("admin.slack.test")}
            </Button>
            <Button
              variant="ghost"
              className="text-red-600"
              onClick={async () => {
                if (!(await askConfirm(t("admin.slack.removeConfirm")))) return;
                void run(async () => {
                  await api.slack.remove(token);
                  await load();
                });
              }}
            >
              {t("admin.slack.remove")}
            </Button>
          </div>
        </div>
      ) : (
        <Button
          onClick={() =>
            void run(async () => {
              window.location.href = (await api.slack.install(token)).url;
            })
          }
        >
          {t("admin.slack.install")}
        </Button>
      )}
    </Card>
  );
}

/** Account: how this person is told about trainings. Shown only when there is more than email. */
export function DeliveryCard({ token }: { token: string }) {
  const { t } = useI18n();
  const { run, view } = useFeedback();
  const [delivery, setDelivery] = useState<MyDeliveryView | null>(null);
  useEffect(() => {
    void run(async () => setDelivery((await api.slack.mine(token)).delivery));
  }, [run, token]);
  if (!delivery || delivery.available.length < 2) return null;
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">{t("account.delivery.title")}</h2>
      <p className="text-sm text-slate-500">{t("account.delivery.intro")}</p>
      {view}
      <Select
        value={delivery.own ?? ""}
        onChange={(e) => {
          const channel = (e.target.value || null) as DeliveryChannel | null;
          void run(async () => {
            setDelivery((await api.slack.setMine(token, channel)).delivery);
            return t("account.delivery.saved");
          });
        }}
      >
        <option value="">{t("account.delivery.default")}</option>
        {delivery.available.map((c) => (
          <option key={c} value={c}>
            {c === "email" ? t("account.delivery.email") : c === "slack" ? SLACK : TEAMS}
          </option>
        ))}
      </Select>
    </Card>
  );
}
