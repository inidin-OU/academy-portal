"use client";
/**
 * The filter fields of the training report: kind, grouping or days, team, course, department and period. Its own
 * part so the reports page keeps only the state and the form around them.
 */
import type { TrainingReportOptions, TrainingReportSettings } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Field, Input, Select } from "@/components/ui";

/** The report's settings as form fields; every change goes through `change`, which also drops a shown report. */
export function ReportFilters({
  settings,
  options,
  change,
}: {
  settings: TrainingReportSettings;
  options: TrainingReportOptions;
  change: (patch: Partial<TrainingReportSettings>) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <Field label={t("reports.kind")}>
        <Select
          value={settings.kind}
          onChange={(e) => change({ kind: e.target.value as TrainingReportSettings["kind"] })}
        >
          {(["overdue", "expiring", "compliance"] as const).map((kind) => (
            <option key={kind} value={kind}>
              {t(`reports.${kind}`)}
            </option>
          ))}
        </Select>
      </Field>
      {settings.kind === "compliance" && (
        <Field label={t("reports.groupBy")}>
          <Select
            value={settings.groupBy}
            onChange={(e) => change({ groupBy: e.target.value as TrainingReportSettings["groupBy"] })}
          >
            {(["team", "department", "manager"] as const).map((group) => (
              <option key={group} value={group}>
                {t(`reports.${group}`)}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {settings.kind === "expiring" && (
        <Field label={t("reports.days")}>
          <Input
            type="number"
            min={1}
            max={365}
            required
            value={settings.days}
            onChange={(e) => change({ days: Number(e.target.value) })}
          />
        </Field>
      )}
      <Field label={t("reports.team")}>
        <Select value={settings.teamId ?? ""} onChange={(e) => change({ teamId: e.target.value || undefined })}>
          <option value="">{t("reports.all")}</option>
          {options.teams.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("reports.course")}>
        <Select value={settings.courseId ?? ""} onChange={(e) => change({ courseId: e.target.value || undefined })}>
          <option value="">{t("reports.all")}</option>
          {options.courses.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("reports.department")}>
        <Select value={settings.department ?? ""} onChange={(e) => change({ department: e.target.value || undefined })}>
          <option value="">{t("reports.all")}</option>
          {options.departments.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("reports.from")}>
        <Input
          type="date"
          value={settings.from ?? ""}
          max={settings.until}
          onChange={(e) => change({ from: e.target.value || undefined })}
        />
      </Field>
      <Field label={t("reports.until")}>
        <Input
          type="date"
          value={settings.until ?? ""}
          min={settings.from}
          onChange={(e) => change({ until: e.target.value || undefined })}
        />
      </Field>
    </div>
  );
}
