"use client";

import { useCallback, useEffect, useState } from "react";
import type { DeliveryChannel, DeliveryOverview, TeamsAppView } from "@academy/contracts";
import { Badge, Button, Card, Field, Select } from "@/components/ui";
import { useFeedback } from "@/components/admin";
import { api, saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { askConfirm } from "@/components/dialogs";
import { MoreHelp } from "@/components/more-help";
import { Steps } from "@/components/steps";

/** Product names and Microsoft's fixed client ids, not translated. */
const TEAMS = "Microsoft Teams";
const SLACK = "Slack";
const TEAMS_CLIENTS = ["1fec8e78-bce4-4aaf-ab1b-5451cc387264", "5e3ce6c0-2b1f-4285-8d4b-75ee78787346"];
const PERMISSION = "TeamsActivity.Send";

/** Admin → Integrations → Microsoft Teams (ADR 0072): the Teams app made from the organisation's Entra app. */
export function MsTeamsPanel({ token }: { token: string }) {
  const { t, dateTime } = useI18n();
  const { run, view } = useFeedback();
  const [teams, setTeams] = useState<TeamsAppView | null>(null);
  const [connectionId, setConnectionId] = useState("");
  const [activity, setActivity] = useState(false);
  const [bot, setBot] = useState(false);
  const show = useCallback((v: TeamsAppView) => {
    setTeams(v);
    setConnectionId(v.setup?.connectionId ?? v.connections[0]?.id ?? "");
    setActivity(v.setup?.activity ?? false);
    setBot(v.setup?.bot ?? false);
  }, []);
  useEffect(() => {
    void run(async () => show((await api.msteams.get(token)).teams));
  }, [run, token, show]);
  if (!teams) return view;
  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-semibold">{TEAMS}</h2>
        <p className="mt-0.5 max-w-2xl text-sm text-slate-500">{t("admin.msteams.intro")}</p>
        <MoreHelp to="msteams" />
      </div>
      {view}
      {teams.connections.length === 0 ? (
        <p className="text-sm">{t("admin.msteams.needsMicrosoft")}</p>
      ) : (
        <>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                show((await api.msteams.save(token, { connectionId, activity, bot })).teams);
                return t("admin.msteams.saved");
              });
            }}
          >
            <Field label={t("admin.msteams.connection")} hint={t("admin.msteams.connectionHint")}>
              <Select value={connectionId} onChange={(e) => setConnectionId(e.target.value)}>
                {teams.connections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={activity} onChange={(e) => setActivity(e.target.checked)} />
              {t("admin.msteams.activity", { permission: PERMISSION })}
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={bot} onChange={(e) => setBot(e.target.checked)} />
              <span>
                {t("admin.msteams.bot")}
                <span className="block text-xs text-slate-500">{t("admin.msteams.botHint")}</span>
              </span>
            </label>
            <Button type="submit">{t("common.save")}</Button>
          </form>
          {teams.setup && (
            <div className="space-y-3 text-sm">
              <p>
                <Badge tone="green">{t("admin.msteams.ready")}</Badge>{" "}
                {t("admin.msteams.version", { version: String(teams.setup.version) })} ·{" "}
                {dateTime(teams.setup.updatedAt)}
              </p>
              {teams.setup.packageOutdated && (
                <p className="rounded-lg bg-amber-50 p-3 text-amber-900">{t("admin.msteams.moved")}</p>
              )}
              {!teams.setup.packageOutdated && teams.setup.packageRevised && (
                <p className="rounded-lg bg-amber-50 p-3 text-amber-900">{t("admin.msteams.revised")}</p>
              )}
              <Steps
                steps={[
                  { text: t("admin.msteams.step1"), values: [teams.applicationIdUri] },
                  { text: t("admin.msteams.step2"), values: [teams.scope] },
                  { text: t("admin.msteams.step3"), values: TEAMS_CLIENTS },
                  teams.setup.activity && { text: t("admin.msteams.step4", { permission: PERMISSION }) },
                  teams.setup.bot && { text: t("admin.msteams.botStep1") },
                  teams.setup.bot && { text: t("admin.msteams.botStep2"), values: [teams.botEndpoint] },
                  teams.setup.bot && { text: t("admin.msteams.botStep3") },
                  { text: t("admin.msteams.step5") },
                ]}
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() => void run(async () => saveBlob(await api.msteams.package(token), "academy-teams.zip"))}
                >
                  {t("admin.msteams.download")}
                </Button>
                {teams.setup.activity && (
                  <Button
                    variant="secondary"
                    onClick={() =>
                      void run(async () => {
                        await api.msteams.test(token);
                        return t("admin.msteams.tested");
                      })
                    }
                  >
                    {t("admin.msteams.test")}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  className="text-red-600"
                  onClick={async () => {
                    if (!(await askConfirm(t("admin.msteams.removeConfirm")))) return;
                    void run(async () => {
                      await api.msteams.remove(token);
                      show((await api.msteams.get(token)).teams);
                    });
                  }}
                >
                  {t("admin.msteams.remove")}
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

/** Admin → Integrations: how people hear about trainings unless they choose themselves. Shown when there is more than email. */
export function DeliveryDefaultCard({ token }: { token: string }) {
  const { t } = useI18n();
  const { run, view } = useFeedback();
  const [delivery, setDelivery] = useState<DeliveryOverview | null>(null);
  useEffect(() => {
    void run(async () => setDelivery((await api.msteams.delivery(token)).delivery));
  }, [run, token]);
  if (!delivery || delivery.available.length < 2) return null;
  const name = (c: DeliveryChannel) => (c === "email" ? t("account.delivery.email") : c === "slack" ? SLACK : TEAMS);
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">{t("admin.delivery.title")}</h2>
      {view}
      <Field label={t("admin.delivery.default")} hint={t("admin.delivery.hint")}>
        <Select
          value={delivery.defaultChannel}
          onChange={(e) => {
            const channel = e.target.value as DeliveryChannel;
            void run(async () => {
              setDelivery((await api.msteams.setDelivery(token, channel)).delivery);
              return t("admin.delivery.saved");
            });
          }}
        >
          {delivery.available.map((c) => (
            <option key={c} value={c}>
              {name(c)}
            </option>
          ))}
        </Select>
      </Field>
    </Card>
  );
}
