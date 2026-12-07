"use client";

import {
  reportColumns,
  reportGroupings,
  reportLabels,
  reportSources,
  reportStates,
  type ReportOptions,
  type ReportSource,
  type ReportSpec,
} from "@academy/contracts";
import { Fold } from "@/components/fold";
import { Button, Field, Input, Select } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

/** A new report of a source: its first four columns, no filters, no grouping. */
export const blank = (source: ReportSource): ReportSpec => ({
  source,
  columns: reportColumns[source].slice(0, 4),
  filters: {},
  groupBy: null,
});

/** The folded choices' line: source, grouping and the period when one is set. */
const summary = (spec: ReportSpec, source: string, grouping: string) => {
  const { from, until } = spec.filters;
  return [source, grouping, from || until ? `${from ?? "…"} – ${until ?? "…"}` : null].filter(Boolean).join(" · ");
};

/**
 * The report builder's choices (ADR 0052): source, grouping, filters, states and columns, folded with
 * a line of what is chosen. Open until the report has run, then folded above the result.
 */
export function BuilderFilters({
  options,
  spec,
  busy,
  open,
  onChange,
  onRun,
  onCsv,
}: {
  options: ReportOptions;
  spec: ReportSpec;
  busy: boolean;
  /** Open while there is no result. */
  open: boolean;
  onChange: (next: ReportSpec) => void;
  onRun: () => void;
  onCsv: () => void;
}) {
  const { t, locale } = useI18n();
  const labels = reportLabels[locale];
  const source = spec.source;
  const filters = (patch: Partial<ReportSpec["filters"]>) =>
    onChange({ ...spec, filters: { ...spec.filters, ...patch } });
  const columnLabel = (c: string) => labels.columns[c as keyof typeof labels.columns] ?? c;
  const meta = summary(
    spec,
    labels.sources[source],
    spec.groupBy ? columnLabel(spec.groupBy) : t("reports.builder.noGroup"),
  );

  return (
    <Fold title={t("reports.filters")} meta={meta} open={open} defaultOpen testId="report-builder-filters">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onRun();
        }}
      >
        <fieldset disabled={busy} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label={t("reports.builder.source")}>
              <Select value={source} onChange={(e) => onChange(blank(e.target.value as ReportSource))}>
                {reportSources.map((s) => (
                  <option key={s} value={s}>
                    {labels.sources[s]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("reports.groupBy")}>
              <Select
                value={spec.groupBy ?? ""}
                onChange={(e) => onChange({ ...spec, groupBy: e.target.value || null })}
              >
                <option value="">{t("reports.builder.noGroup")}</option>
                {reportGroupings[source].map((g) => (
                  <option key={g} value={g}>
                    {columnLabel(g)}
                  </option>
                ))}
              </Select>
            </Field>
            {(source === "rounds" || source === "progress") && (
              <Field label={t("reports.team")}>
                <Select
                  value={spec.filters.teamId ?? ""}
                  onChange={(e) => filters({ teamId: e.target.value || undefined })}
                >
                  <option value="">{t("reports.all")}</option>
                  {options.teams.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {source !== "evidence" && (
              <Field label={t("reports.course")}>
                <Select
                  value={spec.filters.courseId ?? ""}
                  onChange={(e) => filters({ courseId: e.target.value || undefined })}
                >
                  <option value="">{t("reports.all")}</option>
                  {options.courses.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label={t("reports.department")}>
              <Select
                value={spec.filters.department ?? ""}
                onChange={(e) => filters({ department: e.target.value || undefined })}
              >
                <option value="">{t("reports.all")}</option>
                {options.departments.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("reports.builder.location")}>
              <Select
                value={spec.filters.location ?? ""}
                onChange={(e) => filters({ location: e.target.value || undefined })}
              >
                <option value="">{t("reports.all")}</option>
                {options.locations.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("reports.manager")}>
              <Select
                value={spec.filters.managerId ?? ""}
                onChange={(e) => filters({ managerId: e.target.value || undefined })}
              >
                <option value="">{t("reports.all")}</option>
                {options.managers.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("reports.from")}>
              <Input
                type="date"
                value={spec.filters.from ?? ""}
                max={spec.filters.until}
                onChange={(e) => filters({ from: e.target.value || undefined })}
              />
            </Field>
            <Field label={t("reports.until")}>
              <Input
                type="date"
                value={spec.filters.until ?? ""}
                min={spec.filters.from}
                onChange={(e) => filters({ until: e.target.value || undefined })}
              />
            </Field>
            {(source === "rounds" || source === "evidence") && (
              <Field label={t("reports.builder.expiring")} hint={t("reports.builder.expiringHint")}>
                <Input
                  type="number"
                  min={1}
                  max={365}
                  value={spec.filters.expiringWithinDays ?? ""}
                  onChange={(e) =>
                    filters({
                      expiringWithinDays: e.target.value
                        ? Math.min(365, Math.max(1, Number(e.target.value)))
                        : undefined,
                    })
                  }
                />
              </Field>
            )}
          </div>
          <StatesAndColumns spec={spec} onChange={onChange} />
          <p className="text-sm text-slate-500">{t("reports.builder.periodHint")}</p>
          <div className="flex flex-wrap gap-3">
            <Button type="submit">{busy ? t("common.loading") : t("reports.run")}</Button>
            <Button type="button" variant="secondary" onClick={onCsv}>
              {t("reports.csv")}
            </Button>
          </div>
        </fieldset>
      </form>
    </Fold>
  );
}

/** Which states the report keeps and which columns it shows (at least one). */
function StatesAndColumns({ spec, onChange }: { spec: ReportSpec; onChange: (next: ReportSpec) => void }) {
  const { t, locale } = useI18n();
  const labels = reportLabels[locale];
  const source = spec.source;
  const filters = (patch: Partial<ReportSpec["filters"]>) =>
    onChange({ ...spec, filters: { ...spec.filters, ...patch } });
  const columnLabel = (c: string) => labels.columns[c as keyof typeof labels.columns] ?? c;
  const stateLabel = (s: string) => labels.states[s as keyof typeof labels.states] ?? s;
  const toggle = (list: string[], value: string) =>
    list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
  return (
    <>
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">{t("reports.state")}</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          {reportStates[source].map((s) => (
            <label key={s} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={spec.filters.states?.includes(s) ?? false}
                onChange={() => {
                  const next = toggle(spec.filters.states ?? [], s);
                  filters({ states: next.length ? next : undefined });
                }}
              />
              {stateLabel(s)}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">{t("reports.builder.columns")}</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          {reportColumns[source].map((c) => (
            <label key={c} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={spec.columns.includes(c)}
                disabled={spec.columns.length === 1 && spec.columns.includes(c)}
                onChange={() =>
                  onChange({
                    ...spec,
                    columns: (reportColumns[source] as readonly string[]).filter((x) =>
                      x === c ? !spec.columns.includes(c) : spec.columns.includes(x),
                    ),
                  })
                }
              />
              {columnLabel(c)}
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}
