"use client";
/**
 * Training reports: run a report with filters, schedule it as an e-mail, or build one. The filter fields and the
 * result table live in `_parts/`.
 */
import { useEffect, useState, type FormEvent } from "react";
import type {
  ReportSubscription,
  TrainingReport,
  TrainingReportOptions,
  TrainingReportSettings,
} from "@academy/contracts";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { usePersonDay } from "@/components/person-due";
import { api, saveBlob } from "@/lib/api";
import { useFeedback } from "@/components/admin";
import { ReportBuilder } from "@/components/report-builder";
import { FormDialog } from "@/components/form-dialog";
import { TabBar, useTab } from "@/components/tabs";
import { Explain } from "@/components/steps";
import { pageSize } from "./_parts/report-table";
import {
  filtersElement,
  resultElement,
  scheduleElement,
  subscriptionsElement,
  type SubscriptionActs,
} from "./_parts/report-parts";

/** The page's parts (#training, #scheduled, #builder): one shown at a time. */
const PARTS = ["training", "scheduled", "builder"] as const;

const initial: TrainingReportSettings = { kind: "overdue", groupBy: "team", days: 30 };

export default function ReportsPage() {
  const { session } = useAuth();
  return session ? <Reports key={session.token} token={session.token} /> : null;
}

function Reports({ token }: { token: string }) {
  const { t, dateTime, number } = useI18n();
  const { run, quiet, view } = useFeedback();
  const [settings, setSettings] = useState<TrainingReportSettings>(initial);
  const [options, setOptions] = useState<TrainingReportOptions | null>(null);
  const [report, setReport] = useState<TrainingReport | null>(null);
  const [subscriptions, setSubscriptions] = useState<ReportSubscription[]>([]);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);
  const [name, setName] = useState("");
  const [cadence, setCadence] = useState<"weekly" | "monthly">("weekly");
  const [editing, setEditing] = useState<ReportSubscription | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const [part, setPart] = useTab(PARTS);
  useEffect(() => {
    let active = true;
    void quiet(async () => {
      const value = await api.trainingReports.options(token);
      if (active) setOptions(value);
    });
    void quiet(async () => {
      const value = await api.trainingReports.subscriptions(token);
      if (active) setSubscriptions(value.subscriptions);
    });
    return () => {
      active = false;
    };
  }, [token, quiet]);
  const reloadSubscriptions = async () =>
    setSubscriptions((await api.trainingReports.subscriptions(token)).subscriptions);
  const perform = (fn: () => Promise<string | void>) => {
    setBusy(true);
    void run(fn).finally(() => setBusy(false));
  };
  const change = (patch: Partial<TrainingReportSettings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    setReport(null);
    setPage(0);
  };
  const resetEditor = () => {
    setEditing(null);
    setName("");
    setCadence("weekly");
    setScheduling(false);
  };
  const theirDay = usePersonDay();
  const size = report ? (report.settings.kind === "compliance" ? report.groups.length : report.rows.length) : 0;
  const pages = Math.max(1, Math.ceil(size / pageSize));
  /** Runs the report with the filters set. */
  const runReport = (e: FormEvent) => {
    e.preventDefault();
    perform(async () => {
      setReport(null);
      const result = await api.trainingReports.query(token, settings);
      setReport(result);
      setPage(0);
    });
  };
  /** Saves the report shown as a CSV file. */
  const exportCsv = (shown: TrainingReport) =>
    perform(async () =>
      saveBlob(await api.trainingReports.export(token, shown.settings), `training-${shown.settings.kind}.csv`),
    );
  const subscribe = () => (setEditing(null), setName(""), setCadence("weekly"), setScheduling(true));
  /** Saves the schedule being made or changed. */
  const saveSchedule = (e: FormEvent) => {
    e.preventDefault();
    perform(async () => {
      const body = {
        name,
        report: editing ? editing.report : settings,
        cadence,
        enabled: editing?.enabled ?? true,
      };
      if (editing) await api.trainingReports.update(token, editing.id, body);
      else await api.trainingReports.create(token, body);
      resetEditor();
      await reloadSubscriptions();
      return t("reports.saved");
    });
  };
  /** What can be done with a scheduled report: change it, show it, pause or resume it, delete it. */
  const acts: SubscriptionActs = {
    edit: (s) => {
      setEditing(s);
      setName(s.name);
      setCadence(s.cadence);
      setScheduling(true);
    },
    show: (s) => {
      setSettings(s.report);
      setReport(null);
      setPage(0);
      setPart("training");
    },
    toggle: (s) =>
      perform(async () => {
        await api.trainingReports.update(token, s.id, {
          name: s.name,
          report: s.report,
          cadence: s.cadence,
          enabled: !s.enabled,
        });
        if (editing?.id === s.id) resetEditor();
        await reloadSubscriptions();
        return t("reports.saved");
      }),
    remove: (s) =>
      perform(async () => {
        await api.trainingReports.remove(token, s.id);
        if (editing?.id === s.id) resetEditor();
        await reloadSubscriptions();
        return t("reports.removed");
      }),
  };
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">{t("reports.title")}</h1>
        <Explain text={t("reports.intro")} className="mt-2" />
      </header>
      <TabBar
        tabs={PARTS.map((id) => ({
          id,
          label:
            id === "scheduled" ? `${t("reports.parts.scheduled")} (${subscriptions.length})` : t(`reports.parts.${id}`),
        }))}
        value={part}
        onChange={setPart}
        label={t("reports.title")}
      />
      {!scheduling && view}
      {part === "training" && options && filtersElement(t, { settings, options, report, busy, change, runReport })}
      {part === "training" &&
        report &&
        resultElement({ t, dateTime, number, report, size, page, pages, setPage, theirDay, exportCsv, subscribe })}
      {/* Scheduling a report as an e-mail, or changing a schedule, happens in a window. */}
      <FormDialog
        open={scheduling}
        onClose={resetEditor}
        title={t(editing ? "reports.editing" : "reports.subscribe")}
        intro={t("reports.schedule")}
        dirty={!!name.trim()}
      >
        {view}
        {options &&
          scheduleElement(t, {
            busy,
            editing,
            settings,
            name,
            setName,
            cadence,
            setCadence,
            resetEditor,
            saveSchedule,
          })}
      </FormDialog>
      {part === "scheduled" && subscriptionsElement({ t, dateTime, subscriptions, options, busy }, acts)}
      {part === "builder" && <ReportBuilder token={token} />}
    </div>
  );
}
