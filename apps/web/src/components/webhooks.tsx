"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  isChannelEvent,
  webhookEventGroups,
  type TeamSummary,
  type WebhookDeliveryView,
  type WebhookEventType,
  type WebhookFormat,
  type WebhookView,
} from "@academy/contracts";
import { Badge, Button, Card, ErrorText, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { LOCALES, LOCALE_NAMES, useI18n, type Locale } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { MoreHelp } from "@/components/more-help";
import { Explain } from "@/components/steps";
import { FormDialog } from "@/components/form-dialog";

/** Message keys can't hold dots: `person.created` → `person_created`. */
type EventKey = { [K in WebhookEventType]: K extends `${infer A}.${infer B}` ? `${A}_${B}` : K }[WebhookEventType];
const eventKey = (e: WebhookEventType) => e.replace(".", "_") as EventKey;

/** The address without its query, which may hold the receiver's key (Teams workflows do). */
const shownUrl = (url: string) => {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}${u.search ? "?…" : ""}`;
  } catch {
    return url;
  }
};

/** Teams and Slack channels only get news about teams, courses and sessions. */
const groupsFor = (format: WebhookFormat) =>
  webhookEventGroups
    .map((g) => ({ ...g, events: format === "json" ? g.events : g.events.filter(isChannelEvent) }))
    .filter((g) => g.events.length);

function EventPicker({
  value,
  onChange,
  format,
}: {
  value: WebhookEventType[];
  onChange: (v: WebhookEventType[]) => void;
  format: WebhookFormat;
}) {
  const { t } = useI18n();
  const toggle = (events: WebhookEventType[], on: boolean) =>
    onChange(on ? [...new Set([...value, ...events])] : value.filter((e) => !events.includes(e)));
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {groupsFor(format).map((g) => (
        <fieldset key={g.id} className="space-y-1 text-sm">
          <legend className="mb-1 flex items-center gap-2 font-medium">
            <input
              type="checkbox"
              checked={g.events.every((e) => value.includes(e))}
              onChange={(ev) => toggle(g.events, ev.target.checked)}
            />
            {t(`admin.webhooks.groups.${g.id}`)}
          </legend>
          {g.events.map((e) => (
            <label key={e} className="flex items-start gap-2 pl-5">
              <input
                type="checkbox"
                className="mt-1"
                checked={value.includes(e)}
                onChange={(ev) => toggle([e], ev.target.checked)}
              />
              <span>
                {t(`admin.webhooks.events.${eventKey(e)}`)} <code className="text-xs text-slate-500">{e}</code>
              </span>
            </label>
          ))}
        </fieldset>
      ))}
    </div>
  );
}

function SecretNotice({ secret }: { secret: string }) {
  const { t } = useI18n();
  return (
    <div
      className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950"
      role="status"
    >
      <p className="font-medium">{t("admin.webhooks.secretOnce")}</p>
      <code className="block break-all rounded bg-white px-2 py-1 text-xs dark:bg-slate-900">{secret}</code>
    </div>
  );
}

function Deliveries({ token, webhook }: { token: string; webhook: WebhookView }) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [items, setItems] = useState<WebhookDeliveryView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.webhookDeliveries(token, webhook.id).then(
      (r) => setItems(r.deliveries),
      (e) => setError(errorText(e)),
    );
  }, [token, webhook.id, errorText]);
  useEffect(load, [load]);

  async function retry(d: WebhookDeliveryView) {
    setError(null);
    try {
      await api.retryWebhookDelivery(token, webhook.id, d.id);
      load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  const tone = (s: WebhookDeliveryView["status"]) =>
    s === "delivered" ? "green" : s === "pending" ? "amber" : "slate";
  return (
    <div className="space-y-2">
      {items && items.length === 0 && <p className="text-sm text-slate-500">{t("admin.webhooks.noDeliveries")}</p>}
      {items && items.length > 0 && (
        <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
          {items.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
              <code className="min-w-0 flex-1 text-xs">{d.eventType}</code>
              <Badge tone={tone(d.status)}>{t(`admin.webhooks.status.${d.status}`)}</Badge>
              <span className="text-xs text-slate-500">
                {dateTime(d.createdAt)} · {t("admin.webhooks.attempts", { n: d.attempts })}
                {d.lastError ? ` · ${d.lastError}` : d.lastStatus ? ` · HTTP ${d.lastStatus}` : ""}
                {d.nextAttemptAt ? ` · ${t("admin.webhooks.nextAttempt", { when: dateTime(d.nextAttemptAt) })}` : ""}
              </span>
              {d.status !== "delivered" && (
                <Button variant="ghost" className="px-2 py-0.5 text-xs" onClick={() => void retry(d)}>
                  {t("admin.webhooks.sendAgain")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <ErrorText error={error} />
    </div>
  );
}

function WebhookItem({
  token,
  webhook,
  onChange,
  onSecret,
}: {
  token: string;
  webhook: WebhookView;
  onChange: () => void;
  onSecret: (s: string) => void;
}) {
  const { t, relative } = useI18n();
  const errorText = useErrorText();
  const [open, setOpen] = useState<"deliveries" | "events" | null>(null);
  const [events, setEvents] = useState<WebhookEventType[]>(webhook.events);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>, done?: string) {
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (done) setNotice(done);
      onChange();
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function test() {
    await run(async () => {
      const { delivery } = await api.testWebhook(token, webhook.id);
      // Shown as it is: a plain error would reach errorText and come out as "Something went wrong".
      if (delivery.status !== "delivered") {
        setError(t("admin.webhooks.testFailed", { reason: delivery.lastError ?? `HTTP ${delivery.lastStatus}` }));
        return;
      }
      setNotice(t("admin.webhooks.testOk", { status: String(delivery.lastStatus) }));
    });
  }

  const state = !webhook.active ? (webhook.pausedReason === "failing" ? "failing" : "paused") : "active";
  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="min-w-0 flex-1">
          <span className="block break-all font-medium">{webhook.description || shownUrl(webhook.url)}</span>
          {webhook.description && (
            <span className="block break-all text-xs text-slate-500">{shownUrl(webhook.url)}</span>
          )}
          <span className="block text-xs text-slate-500">
            {t("admin.webhooks.eventCount", { n: webhook.events.length })}
            {webhook.lastSuccessAt
              ? ` · ${t("admin.webhooks.lastSuccess", { when: relative(webhook.lastSuccessAt) })}`
              : ""}
            {webhook.lastFailureAt
              ? ` · ${t("admin.webhooks.lastFailure", { when: relative(webhook.lastFailureAt) })}`
              : ""}
            {webhook.pending ? ` · ${t("admin.webhooks.pending", { n: webhook.pending })}` : ""}
          </span>
        </span>
        {webhook.format !== "json" && (
          <Badge tone="brand">
            {t(`admin.webhooks.formats.${webhook.format}`)}
            {webhook.team ? ` · ${webhook.team.name}` : ""}
          </Badge>
        )}
        <Badge tone={state === "active" ? "green" : "amber"}>{t(`admin.webhooks.state.${state}`)}</Badge>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" className="px-2.5 py-1 text-xs" onClick={() => void test()}>
          {t("admin.webhooks.test")}
        </Button>
        <Button
          variant="ghost"
          className="px-2.5 py-1 text-xs"
          onClick={() => setOpen(open === "deliveries" ? null : "deliveries")}
        >
          {t("admin.webhooks.deliveries")}
        </Button>
        <Button
          variant="ghost"
          className="px-2.5 py-1 text-xs"
          onClick={() => setOpen(open === "events" ? null : "events")}
        >
          {t("admin.webhooks.editEvents")}
        </Button>
        <Button
          variant="ghost"
          className="px-2.5 py-1 text-xs"
          onClick={() => void run(() => api.updateWebhook(token, webhook.id, { active: !webhook.active }))}
        >
          {webhook.active ? t("admin.webhooks.pause") : t("admin.webhooks.resume")}
        </Button>
        <Button
          variant="ghost"
          className="px-2.5 py-1 text-xs"
          onClick={async () => {
            if (!(await askConfirm(t("admin.webhooks.rotateConfirm")))) return;
            void run(async () => onSecret((await api.rotateWebhookSecret(token, webhook.id)).secret));
          }}
        >
          {t("admin.webhooks.rotate")}
        </Button>
        <Button
          variant="ghost"
          className="px-2.5 py-1 text-xs text-red-600"
          onClick={async () => {
            if (!(await askConfirm(t("admin.webhooks.deleteConfirm", { url: shownUrl(webhook.url) })))) return;
            void run(() => api.deleteWebhook(token, webhook.id));
          }}
        >
          {t("admin.webhooks.delete")}
        </Button>
      </div>
      {open === "deliveries" && <Deliveries token={token} webhook={webhook} />}
      {open === "events" && (
        <div className="space-y-3">
          <EventPicker value={events} onChange={setEvents} format={webhook.format} />
          <Button
            disabled={!events.length}
            onClick={() => void run(() => api.updateWebhook(token, webhook.id, { events }), t("admin.webhooks.saved"))}
          >
            {t("admin.webhooks.saveEvents")}
          </Button>
        </div>
      )}
      {notice && (
        <p className="text-sm text-green-700 dark:text-green-400" role="status">
          {notice}
        </p>
      )}
      <ErrorText error={error} />
    </li>
  );
}

/**
 * Outgoing webhooks (ADR 0033): HTTPS addresses that receive the organisation's events, signed
 * after Standard Webhooks, for automations (n8n, Zapier, Make, Power Automate) and own systems.
 */
export function WebhooksPanel({ token }: { token: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [webhooks, setWebhooks] = useState<WebhookView[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [events, setEvents] = useState<WebhookEventType[]>([]);
  const [format, setFormat] = useState<WebhookFormat>("json");
  const { locale: myLocale } = useI18n();
  const [locale, setLocale] = useState<Locale>(myLocale);
  const [teamId, setTeamId] = useState("");
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.webhooks(token).then(
      (r) => setWebhooks(r.webhooks),
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);
  useEffect(load, [load]);
  useEffect(() => {
    if (adding && format !== "json")
      api.teams.list(token).then(
        (r) => setTeams(r.teams),
        () => setTeams([]),
      );
  }, [adding, format, token]);

  function chooseFormat(f: WebhookFormat) {
    setFormat(f);
    setEvents((v) => (f === "json" ? v : v.filter(isChannelEvent)));
    if (f === "json") setTeamId("");
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await api.createWebhook(token, {
        url: url.trim(),
        description: description.trim(),
        events,
        format,
        locale,
        teamId: teamId || null,
      });
      setSecret(created.secret);
      setAdding(false);
      setUrl("");
      setDescription("");
      setEvents([]);
      setFormat("json");
      setTeamId("");
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">{t("admin.webhooks.title")}</h2>
        <Explain text={`${t("admin.webhooks.intro")} ${t("admin.webhooks.signing")}`} className="mt-1 max-w-2xl" />
        <MoreHelp to="webhooks-admin" />
      </div>
      {secret && <SecretNotice secret={secret} />}
      {webhooks && webhooks.length === 0 && !adding && (
        <p className="text-sm text-slate-500">{t("admin.webhooks.none")}</p>
      )}
      {webhooks && webhooks.length > 0 && (
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {webhooks.map((w) => (
            <WebhookItem key={w.id} token={token} webhook={w} onChange={load} onSecret={setSecret} />
          ))}
        </ul>
      )}
      <Button variant="secondary" onClick={() => setAdding(true)}>
        {t("admin.webhooks.add")}
      </Button>
      <FormDialog
        open={adding}
        onClose={() => setAdding(false)}
        size="lg"
        title={t("admin.webhooks.add")}
        dirty={!!url.trim()}
      >
        <form className="space-y-3" onSubmit={(e) => void add(e)}>
          <Field label={t("admin.webhooks.format")} hint={t(`admin.webhooks.formatHint.${format}`)}>
            <Select value={format} onChange={(e) => chooseFormat(e.target.value as WebhookFormat)}>
              {(["json", "teams", "slack"] as const).map((f) => (
                <option key={f} value={f}>
                  {t(`admin.webhooks.formats.${f}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("admin.webhooks.url")} hint={t("admin.webhooks.urlHint")}>
            <Input
              type="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://n8n.example.com/webhook/…"
            />
          </Field>
          <Field label={t("admin.webhooks.description")}>
            <Input
              value={description}
              maxLength={200}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("admin.webhooks.descriptionPlaceholder")}
            />
          </Field>
          {format !== "json" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("admin.webhooks.team")} hint={t("admin.webhooks.teamHint")}>
                <Select value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                  <option value="">{t("admin.webhooks.allTeams")}</option>
                  {teams.map((tm) => (
                    <option key={tm.id} value={tm.id}>
                      {tm.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("admin.webhooks.language")}>
                <Select value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>
                  {LOCALES.map((l) => (
                    <option key={l} value={l}>
                      {LOCALE_NAMES[l]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          )}
          <EventPicker value={events} onChange={setEvents} format={format} />
          <div className="flex gap-2">
            <Button type="submit" disabled={busy || !url.trim() || !events.length}>
              {t("admin.webhooks.create")}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
              {t("common.cancel")}
            </Button>
          </div>
          <ErrorText error={error} />
        </form>
      </FormDialog>
      {!adding && <ErrorText error={error} />}
    </Card>
  );
}
