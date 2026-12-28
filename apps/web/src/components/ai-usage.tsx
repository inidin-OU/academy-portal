"use client";
/** An organisation's AI use per provider, model and task, with the models its chain gave up and its total outages. */
import { useCallback, useEffect, useState } from "react";
import {
  aiPurposes,
  type AiConnectionView,
  type AiFallbackRow,
  type AiOutageRow,
  type AiPurpose,
  type AiUsageView,
} from "@academy/contracts";
import { Fold, Folds } from "@/components/fold";
import { Explain } from "@/components/steps";
import { Button, Card, ErrorText, Select } from "@/components/ui";
import { api, type AiSetupPrefix } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { zoneName } from "@/lib/time-zone";
import { useErrorText } from "@/lib/use-error-text";

/** The periods the use can be shown for. */
const USAGE_DAYS = [7, 30, 90] as const;

/** The reasons a model is given up (ADR 0546) that have words of their own; any other code is shown as it is. */
const CODES = [
  "stream_stalled:first_output",
  "stream_stalled:pause",
  "call_timeout:total",
  "call_timeout:first_output",
  "call_timeout:pause",
  "rate_limited",
  "no_credit",
  "paused",
  "invalid_output",
  "network",
  "error",
] as const;
type Code = (typeof CODES)[number];
const codeKey = (c: Code) => c.replace(":", "_") as Replace<Code>;
type Replace<S extends string> = S extends `${infer A}:${infer B}` ? `${A}_${B}` : S;

function useMoney() {
  const { number } = useI18n();
  return (n: number) => number(n, { style: "currency", currency: "EUR" });
}

/** A reason's words: the known codes, no credit with what said so, an HTTP status with its number, else the code itself. */
function useReason() {
  const { t } = useI18n();
  return (code: string) => {
    if ((CODES as readonly string[]).includes(code)) return t(`aiSetup.health.codes.${codeKey(code as Code)}`);
    // `no_credit:billing_error`: the vendor's code or the name of its words, kept as it is (ADR 0546).
    const credit = /^no_credit:([a-z_]+)$/.exec(code);
    if (credit) return `${t("aiSetup.health.codes.no_credit")} (${credit[1] ?? ""})`;
    const http = /^http_(\d{3})$/.exec(code);
    return http ? t("aiSetup.health.codes.http", { status: http[1] ?? "" }) : code;
  };
}

/** A task's name, or "no task". */
function useTask() {
  const { t } = useI18n();
  return (p: string | null) =>
    p && (aiPurposes as readonly string[]).includes(p)
      ? t(`aiSetup.purposes.${p as AiPurpose}`)
      : p
        ? p
        : t("aiSetup.usage.noTask");
}

/**
 * What each provider (one key) served, per model and task (ADR 0237): calls, the amount (tokens,
 * minutes of audio, characters read aloud), cost and when last used, so a set-up shows which model
 * really took a task, the live conversations' for one. Below, over the same period, how the
 * organisation's own chain held up (ADR 0551): the models given up and the total outages.
 */
export function UsageCard({
  token,
  prefix,
  connections,
}: {
  token: string;
  prefix: AiSetupPrefix;
  connections: AiConnectionView[];
}) {
  const { t, number, dateTime, formatIn } = useI18n();
  const money = useMoney();
  const task = useTask();
  const errorText = useErrorText();
  const [days, setDays] = useState<number>(30);
  const [usage, setUsage] = useState<AiUsageView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    api.aiSetup.usage(token, prefix, days).then(setUsage, (err: unknown) => setError(errorText(err)));
  }, [token, prefix, days, errorText]);
  useEffect(load, [load]);

  const nameOf = (id: string) => connections.find((c) => c.id === id)?.name ?? "–";
  const amount = (r: AiUsageView["rows"][number]) =>
    [
      r.inputTokens || r.outputTokens
        ? t("aiSetup.usage.tokens", { input: number(r.inputTokens), output: number(r.outputTokens) })
        : null,
      r.seconds ? t("aiSetup.usage.minutes", { minutes: number(Math.round((r.seconds / 60) * 10) / 10) }) : null,
      r.characters ? t("aiSetup.usage.characters", { characters: number(r.characters) }) : null,
    ]
      .filter(Boolean)
      .join(", ") || "–";

  return (
    <Card className="space-y-3" data-testid="ai-usage">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{t("aiSetup.usage.title")}</h3>
          <p className="mt-0.5 max-w-3xl text-xs text-slate-500">{t("aiSetup.usage.hint", { days })}</p>
          {usage && (
            <p className="max-w-3xl text-xs text-slate-500">
              {t("aiSetup.usage.since", {
                date: formatIn(usage.since, usage.timeZone, { dateStyle: "medium" }),
                zone: zoneName(usage.timeZone),
              })}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Select
            className="w-32"
            value={String(days)}
            aria-label={t("aiSetup.usage.period")}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            {USAGE_DAYS.map((d) => (
              <option key={d} value={d}>
                {t("aiSetup.usage.days", { days: d })}
              </option>
            ))}
          </Select>
          <Button type="button" variant="ghost" onClick={load}>
            {t("aiSetup.usage.refresh")}
          </Button>
        </div>
      </div>
      <ErrorText error={error} />
      {usage && !usage.rows.length && <p className="text-sm text-slate-500">{t("aiSetup.usage.none")}</p>}
      {usage && usage.rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{t("aiSetup.usage.title")}</caption>
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500 dark:border-slate-800">
                {(["provider", "model", "task", "calls", "fellBack", "amount", "cost", "last"] as const).map((k) => (
                  <th
                    key={k}
                    scope="col"
                    className={`py-2 pr-4 font-medium ${k === "calls" || k === "fellBack" || k === "cost" ? "text-right" : ""}`}
                  >
                    {t(`aiSetup.usage.${k}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {usage.rows.map((r) => (
                <tr key={`${r.connectionId}-${r.model}-${r.purpose ?? ""}`} data-testid="ai-usage-row">
                  <td className="py-2 pr-4">{nameOf(r.connectionId)}</td>
                  <td className="py-2 pr-4 font-mono text-xs">{r.model}</td>
                  <td className="py-2 pr-4">{task(r.purpose)}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{number(r.calls)}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{r.fellBack ? number(r.fellBack) : "–"}</td>
                  <td className="py-2 pr-4 text-xs text-slate-600 dark:text-slate-300">{amount(r)}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{money(r.costEur)}</td>
                  <td className="py-2 pr-4 text-xs text-slate-500">{dateTime(r.lastAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {usage && (
        <Folds>
          <FallbacksFold rows={usage.fallbacks} nameOf={nameOf} />
          <OutagesFold rows={usage.outages} nameOf={nameOf} />
        </Folds>
      )}
    </Card>
  );
}

/** The models of the organisation's own chain given up before another answered (ADR 0546, 0551). */
function FallbacksFold({ rows, nameOf }: { rows: AiFallbackRow[]; nameOf: (id: string) => string }) {
  const { t, number, dateTime } = useI18n();
  const reason = useReason();
  const task = useTask();
  const total = rows.reduce((n, r) => n + r.count, 0);
  return (
    <Fold
      title={t("aiSetup.health.fallbacks")}
      meta={total ? t("aiSetup.health.times", { count: number(total) }) : t("aiSetup.health.fallbacksNone")}
      id="ai-fallbacks"
      testId="ai-fallbacks"
    >
      <Explain text={t("aiSetup.health.fallbacksHint")} />
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{t("aiSetup.health.fallbacks")}</caption>
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500 dark:border-slate-800">
                <th scope="col" className="py-2 pr-4 font-medium">
                  {t("aiSetup.usage.task")}
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  {t("aiSetup.health.givenUp")}
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  {t("aiSetup.health.reason")}
                </th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">
                  {t("aiSetup.health.count")}
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  {t("aiSetup.usage.last")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((r) => (
                <tr key={`${r.purpose ?? ""}-${r.connectionId}-${r.model}-${r.code}`} data-testid="ai-fallback-row">
                  <td className="py-2 pr-4">{task(r.purpose)}</td>
                  <td className="py-2 pr-4">
                    {nameOf(r.connectionId)} <span className="font-mono text-xs text-slate-500">{r.model}</span>
                  </td>
                  <td className="py-2 pr-4 text-xs">{reason(r.code)}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{number(r.count)}</td>
                  <td className="py-2 pr-4 text-xs text-slate-500">{dateTime(r.lastAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Fold>
  );
}

/** The total outages of the organisation's own chain: every model of a task failed (ADR 0551). */
function OutagesFold({ rows, nameOf }: { rows: AiOutageRow[]; nameOf: (id: string) => string }) {
  const { t, number, dateTime } = useI18n();
  const reason = useReason();
  const task = useTask();
  const total = rows.reduce((n, r) => n + r.count, 0);
  return (
    <Fold
      title={t("aiSetup.health.outages")}
      meta={total ? t("aiSetup.health.times", { count: number(total) }) : t("aiSetup.health.outagesNone")}
      id="ai-outages"
      testId="ai-outages"
    >
      <Explain text={t("aiSetup.health.outagesHint")} />
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{t("aiSetup.health.outages")}</caption>
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500 dark:border-slate-800">
                <th scope="col" className="py-2 pr-4 font-medium">
                  {t("aiSetup.usage.task")}
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  {t("aiSetup.health.models")}
                </th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">
                  {t("aiSetup.health.count")}
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  {t("aiSetup.health.first")}
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  {t("aiSetup.usage.last")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((r) => (
                <tr key={`${r.kind}-${r.purpose}-${r.firstAt}`} data-testid="ai-outage-row">
                  <td className="py-2 pr-4">
                    {task(r.purpose)}
                    <span className="block text-xs text-slate-500">{t(`aiSetup.health.kinds.${r.kind}`)}</span>
                  </td>
                  <td className="py-2 pr-4 text-xs">
                    <ol className="space-y-0.5">
                      {r.links.map((l, i) => (
                        <li key={`${i}-${l.connectionId}-${l.model}`}>
                          {nameOf(l.connectionId)} <span className="font-mono text-slate-500">{l.model}</span>:{" "}
                          {reason(l.code)}
                        </li>
                      ))}
                    </ol>
                  </td>
                  <td className="py-2 pr-4 text-right tabular-nums">{number(r.count)}</td>
                  <td className="py-2 pr-4 text-xs text-slate-500">{dateTime(r.firstAt)}</td>
                  <td className="py-2 pr-4 text-xs text-slate-500">{dateTime(r.lastAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Fold>
  );
}
