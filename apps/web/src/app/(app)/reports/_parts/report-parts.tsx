// The training reports page's parts as plain render functions: the filters, the result, the schedule form and the
// list of scheduled reports. The page keeps the state and the steps; these only draw.
import type { Dispatch, FormEvent, SetStateAction } from "react";
import type {
  ReportSubscription,
  TrainingReport,
  TrainingReportOptions,
  TrainingReportSettings,
} from "@academy/contracts";
import { Fold } from "@/components/fold";
import { Explain } from "@/components/steps";
import { Badge, Button, Card, Field, Input, Select } from "@/components/ui";
import type { useI18n } from "@/lib/i18n";
import { ReportFilters } from "./filters";
import { ReportTable } from "./report-table";

/** The texts of the person's language. */
type T = ReturnType<typeof useI18n>["t"];
/** How often a scheduled report is sent. */
type Cadence = "weekly" | "monthly";

/** What the filters work with. */
export interface FiltersOf {
  settings: TrainingReportSettings;
  options: TrainingReportOptions;
  report: TrainingReport | null;
  busy: boolean;
  change: (patch: Partial<TrainingReportSettings>) => void;
  runReport: (e: FormEvent) => void;
}

/** The report's filters, folded once a report is shown. */
export function filtersElement(t: T, { settings, options, report, busy, change, runReport }: FiltersOf) {
  return (
    <Fold
      title={t("reports.filters")}
      meta={[
        t(`reports.${settings.kind}`),
        settings.kind === "compliance" && t(`reports.${settings.groupBy}`),
        settings.from || settings.until ? `${settings.from ?? "…"} – ${settings.until ?? "…"}` : null,
      ]
        .filter(Boolean)
        .join(" · ")}
      open={!report}
      defaultOpen
    >
      <form onSubmit={runReport}>
        <fieldset disabled={busy} className="space-y-4">
          <ReportFilters settings={settings} options={options} change={change} />
          <p className="text-sm text-slate-500">{t("reports.periodHint")}</p>
          <div className="flex flex-wrap gap-3">
            <Button type="submit">{busy ? t("common.loading") : t("reports.run")}</Button>
          </div>
        </fieldset>
      </form>
      <p className="text-sm text-slate-500">{t("reports.countHint")}</p>
    </Fold>
  );
}

/** What the result shows and does. */
export interface ResultOf {
  t: T;
  dateTime: ReturnType<typeof useI18n>["dateTime"];
  number: ReturnType<typeof useI18n>["number"];
  report: TrainingReport;
  size: number;
  page: number;
  pages: number;
  setPage: (page: number) => void;
  theirDay: Parameters<typeof ReportTable>[0]["theirDay"];
  exportCsv: (report: TrainingReport) => void;
  subscribe: () => void;
}

/** A report's result: its counts, its table page by page, the CSV and scheduling it. */
export function resultElement(r: ResultOf) {
  const { t, dateTime, number, report, size, page, pages, setPage, theirDay, exportCsv, subscribe } = r;
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold">{t(`reports.${report.settings.kind}`)}</h2>
        <span className="text-sm text-slate-500">
          {t("reports.generated")}: {dateTime(report.generatedAt)}
        </span>
        <span className="ml-auto flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={() => exportCsv(report)}>
            {t("reports.csv")}
          </Button>
          <Button type="button" variant="secondary" onClick={subscribe}>
            {t("reports.subscribe")}
          </Button>
        </span>
      </div>
      <div className="flex flex-wrap gap-3">
        {(["total", "done", "open", "overdue"] as const).map((key) => (
          <Badge key={key}>
            {t(`reports.${key}`)}: {number(report.counts[key])}
          </Badge>
        ))}
      </div>
      {!size ? <p>{t("reports.empty")}</p> : <ReportTable report={report} page={page} theirDay={theirDay} />}
      {pages > 1 && (
        <div className="flex items-center gap-3">
          <Button variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>
            {t("common.back")}
          </Button>
          <span>{t("reports.page", { page: page + 1, pages })}</span>
          <Button variant="secondary" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>
            {t("common.next")}
          </Button>
        </div>
      )}
    </Card>
  );
}

/** What the schedule form works with. */
export interface ScheduleOf {
  busy: boolean;
  editing: ReportSubscription | null;
  settings: TrainingReportSettings;
  name: string;
  setName: (name: string) => void;
  cadence: Cadence;
  setCadence: Dispatch<SetStateAction<Cadence>>;
  resetEditor: () => void;
  saveSchedule: (e: FormEvent) => void;
}

/** The form that schedules a report as an e-mail, or changes a schedule. */
export function scheduleElement(t: T, s: ScheduleOf) {
  const { busy, editing, settings, name, setName, cadence, setCadence, resetEditor, saveSchedule } = s;
  return (
    <form onSubmit={saveSchedule}>
      <fieldset disabled={busy} className="space-y-3">
        <p className="text-sm text-slate-500">{t(`reports.${(editing ? editing.report : settings).kind}`)}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("reports.subscriptionName")}>
            <Input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={t("reports.cadence")}>
            <Select value={cadence} onChange={(e) => setCadence(e.target.value as "weekly" | "monthly")}>
              <option value="weekly">{t("reports.weekly")}</option>
              <option value="monthly">{t("reports.monthly")}</option>
            </Select>
          </Field>
        </div>
        <div className="flex gap-3">
          <Button type="submit">{t(editing ? "common.save" : "common.create")}</Button>
          <Button type="button" variant="ghost" onClick={resetEditor}>
            {t("common.cancel")}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}

/** What the list of scheduled reports shows. */
export interface SubscriptionsOf {
  t: T;
  dateTime: ReturnType<typeof useI18n>["dateTime"];
  subscriptions: ReportSubscription[];
  options: TrainingReportOptions | null;
  busy: boolean;
}

/** What can be done with one scheduled report. */
export interface SubscriptionActs {
  edit: (s: ReportSubscription) => void;
  show: (s: ReportSubscription) => void;
  toggle: (s: ReportSubscription) => void;
  remove: (s: ReportSubscription) => void;
}

/** The scheduled reports: when each was last and is next sent, and changing, showing, pausing or deleting it. */
export function subscriptionsElement(
  { t, dateTime, subscriptions, options, busy }: SubscriptionsOf,
  { edit, show, toggle, remove }: SubscriptionActs,
) {
  return (
    <Card className="space-y-4">
      <Explain text={t("reports.schedule")} />
      {!subscriptions.length && <p className="text-sm text-slate-500">{t("reports.noSubscriptions")}</p>}
      <ul className="divide-y divide-slate-200 dark:divide-slate-800">
        {subscriptions.map((s) => (
          <li key={s.id} className="space-y-2 py-4">
            <div className="flex flex-wrap gap-3">
              <h3 className="font-semibold">{s.name}</h3>
              <Badge>{t(`reports.${s.cadence}`)}</Badge>
              {!s.enabled && <Badge>{t("reports.paused")}</Badge>}
            </div>
            <p className="text-sm">
              {t(`reports.${s.report.kind}`)} · {t("reports.last")}:{" "}
              {s.lastSentAt ? dateTime(s.lastSentAt) : t("reports.never")}
              {s.enabled && (
                <>
                  {" "}
                  · {t("reports.next")}: {dateTime(s.nextRunAt)}
                </>
              )}
            </p>
            {s.lastError && (
              <p role="status" className="text-sm text-amber-700 dark:text-amber-300">
                {t(`reports.${s.lastError}`)}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {options && (
                <Button variant="secondary" disabled={busy} onClick={() => edit(s)}>
                  {t("common.edit")}
                </Button>
              )}
              <Button variant="ghost" disabled={busy} onClick={() => show(s)}>
                {t("reports.showReport")}
              </Button>
              <Button variant="secondary" disabled={busy || (!options && !s.enabled)} onClick={() => toggle(s)}>
                {t(s.enabled ? "reports.pause" : "reports.resume")}
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => remove(s)}>
                {t("common.delete")}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
