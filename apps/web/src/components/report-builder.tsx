"use client";

// The report builder: saved reports with source, columns, filters and grouping, shared and scheduled.
import { useCallback, useEffect, useState } from "react";
import {
  reportLabels,
  type ReportDefinitionView,
  type ReportOptions,
  type ReportResult,
  type ReportSpec,
  type ReportValue,
} from "@academy/contracts";
import { api, saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useFeedback } from "@/components/admin";
import { FormDialog } from "@/components/form-dialog";
import { Fold } from "@/components/fold";
import { Badge, Button, Card, Field, Input, Select } from "@/components/ui";
import { MoreText } from "@/components/more-text";
import { BuilderFilters, blank } from "@/components/reports/builder-filters";
import { definitionFacts, groupsElement, rowsElement, type Shown } from "@/components/reports/builder-parts";

type Cadence = ReportDefinitionView["cadence"];
const pageSize = 100;

/** Saved reports (ADR 0052): choose a source, columns, filters and grouping; save, share and schedule them. */
export function ReportBuilder({ token }: { token: string }) {
  const { t, locale, number, dateTime } = useI18n();
  const labels = reportLabels[locale];
  const { run, quiet, view } = useFeedback();
  const [options, setOptions] = useState<ReportOptions | null>(null);
  const [definitions, setDefinitions] = useState<ReportDefinitionView[]>([]);
  const [templates, setTemplates] = useState<readonly { key: string; spec: ReportSpec }[]>([]);
  const [spec, setSpec] = useState<ReportSpec>(blank("rounds"));
  const [result, setResult] = useState<ReportResult | null>(null);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<ReportDefinitionView | null>(null);
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [cadence, setCadence] = useState<Cadence>("none");
  const [recipients, setRecipients] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const reload = useCallback(async () => {
    const r = await api.reports.definitions(token);
    setDefinitions(r.definitions);
    setTemplates(r.templates as unknown as { key: string; spec: ReportSpec }[]);
  }, [token]);
  useEffect(() => {
    // Owners who lost reporting access still see and remove their saved reports.
    void quiet(async () => setOptions(await api.reports.options(token)));
    void run(reload);
  }, [token, run, quiet, reload]);

  const perform = (fn: () => Promise<string | void>) => {
    setBusy(true);
    void run(fn).finally(() => setBusy(false));
  };
  const change = (next: ReportSpec) => {
    setSpec(next);
    setResult(null);
    setPage(0);
  };
  const open = (d: ReportDefinitionView | null, next: ReportSpec) => {
    setEditing(d?.mine ? d : null);
    setName(d?.mine ? d.name : "");
    setShared(d?.mine ? d.shared : false);
    setCadence(d?.mine ? d.cadence : "none");
    setRecipients(d?.mine ? d.recipients.map((r) => r.id) : []);
    change(next);
  };
  const columnLabel = (c: string) => labels.columns[c as keyof typeof labels.columns] ?? c;
  const stateLabel = (s: string) => labels.states[s as keyof typeof labels.states] ?? s;
  const show = (c: string, v: ReportValue) => {
    if (v === null) return "—";
    if (typeof v === "boolean") return v ? labels.yes : labels.no;
    if (c === "state" && typeof v === "string") return stateLabel(v);
    if (typeof v === "number") return number(v);
    if (/^\d{4}-\d{2}-\d{2}T/u.test(v)) return dateTime(v);
    return v;
  };
  const toggle = <T,>(list: T[], value: T) =>
    list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
  const source = spec.source;
  const cell = "px-3 py-2 text-left align-top";
  const shown: Shown = { labels, number, columnLabel, stateLabel, show, cell };
  const pages = result ? Math.max(1, Math.ceil(result.rows.length / pageSize)) : 1;

  return (
    <Card className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{t("reports.builder.title")}</h2>
        <MoreText text={t("reports.builder.intro")} className="text-sm text-slate-500" />
      </div>
      {view}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-500">{t("reports.builder.start")}</span>
        <Button variant="secondary" disabled={busy} onClick={() => open(null, blank(source))}>
          {t("reports.builder.new")}
        </Button>
        {templates.map((tpl) => (
          <Button key={tpl.key} variant="ghost" disabled={busy} onClick={() => open(null, tpl.spec)}>
            {t(`reports.${tpl.key as "overdue" | "expiring" | "compliance"}`)}
          </Button>
        ))}
      </div>
      {options && (
        <BuilderFilters
          options={options}
          spec={spec}
          busy={busy}
          open={!result}
          onChange={change}
          onRun={() =>
            perform(async () => {
              setResult(await api.reports.run(token, spec));
              setPage(0);
            })
          }
          onCsv={() => perform(async () => saveBlob(await api.reports.export(token, spec), `report-${source}.csv`))}
        />
      )}

      {result && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Badge>{t("reports.builder.rows", { n: number(result.total) })}</Badge>
            {Object.entries(result.counts).map(([s, n]) => (
              <Badge key={s}>
                {stateLabel(s)}: {number(n)}
              </Badge>
            ))}
          </div>
          {result.spec.groupBy && result.groups.length > 0 && groupsElement(result, shown)}
          {!result.rows.length ? <p>{t("reports.empty")}</p> : rowsElement(result, page, pageSize, shown)}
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
        </div>
      )}

      {options && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
          <Button variant="secondary" onClick={() => setSaving(true)}>
            {t(editing ? "reports.builder.editing" : "reports.builder.save")}
          </Button>
          {editing && (
            <Button variant="ghost" onClick={() => open(null, spec)}>
              {t("common.cancel")}
            </Button>
          )}
        </div>
      )}
      {/* Saving, sharing and scheduling a report in a window (no open form under the result). */}
      {options && (
        <FormDialog
          open={saving}
          onClose={() => setSaving(false)}
          title={t(editing ? "reports.builder.editing" : "reports.builder.save")}
          dirty={!!name.trim() && !editing}
        >
          {view}
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              perform(async () => {
                const body = { name, spec, shared, cadence, recipientIds: cadence === "none" ? [] : recipients };
                if (editing) await api.reports.update(token, editing.id, body);
                else await api.reports.create(token, body);
                await reload();
                setSaving(false);
                return t("reports.builder.saved");
              });
            }}
          >
            <fieldset disabled={busy} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("reports.builder.name")}>
                  <Input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
                </Field>
                <Field label={t("reports.builder.cadence")}>
                  <Select value={cadence} onChange={(e) => setCadence(e.target.value as Cadence)}>
                    <option value="none">{t("reports.builder.noMail")}</option>
                    <option value="weekly">{t("reports.weekly")}</option>
                    <option value="monthly">{t("reports.monthly")}</option>
                  </Select>
                </Field>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
                {t("reports.builder.shared")}
              </label>
              {cadence !== "none" && (
                <fieldset className="space-y-1">
                  <legend className="text-sm font-medium">{t("reports.builder.recipients")}</legend>
                  <p className="text-xs text-slate-500">{t("reports.builder.recipientsHint")}</p>
                  <div className="flex max-h-48 flex-wrap gap-x-4 gap-y-1 overflow-y-auto text-sm">
                    {options.recipients.map((p) => (
                      <label key={p.id} className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={recipients.includes(p.id)}
                          onChange={() => setRecipients(toggle(recipients, p.id))}
                        />
                        {p.name}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              <div className="flex gap-3">
                <Button type="submit" disabled={cadence !== "none" && !recipients.length}>
                  {t(editing ? "common.save" : "common.create")}
                </Button>
                <Button type="button" variant="ghost" onClick={() => setSaving(false)}>
                  {t("common.cancel")}
                </Button>
              </div>
            </fieldset>
          </form>
        </FormDialog>
      )}

      <Fold
        title={t("reports.builder.savedList")}
        count={definitions.length}
        defaultOpen={definitions.length > 0 && !result}
      >
        {!definitions.length && <p className="text-sm text-slate-500">{t("reports.builder.none")}</p>}
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {definitions.map((d) => (
            <li key={d.id} className="space-y-1 py-3 text-sm">
              {definitionFacts(t, d, { labels, dateTime })}
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" disabled={busy || !options} onClick={() => open(d, d.spec)}>
                  {t(d.mine ? "common.edit" : "reports.builder.open")}
                </Button>
                {d.mine && (
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      perform(async () => {
                        await api.reports.remove(token, d.id);
                        if (editing?.id === d.id) open(null, spec);
                        await reload();
                        return t("reports.builder.removed");
                      })
                    }
                  >
                    {t("common.delete")}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Fold>
    </Card>
  );
}
