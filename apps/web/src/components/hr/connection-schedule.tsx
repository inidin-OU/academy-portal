"use client";

/** Step 3 of the HR settings: matching, teams, when it runs, and what a run may do. */
import { Button, Field, Input, Select } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { FormStep } from "./form-step";
import { type Settings } from "./connection-model";
import type { HrConnection, HrForm } from "./use-hr-connection";

/** Matching, teams, the daily hour and zone, creating, deactivating, on or off, and the form's buttons. */
export function HrScheduleFields({ f, c }: { f: HrForm; c: HrConnection }) {
  const { t } = useI18n();
  const { settings, set } = f;
  const { setEditing, busy } = c;
  return (
    <>
      <FormStep n={3} title={t("admin.hr.steps.schedule")} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("admin.hr.matchBy")}>
          <Select value={settings.matchBy} onChange={(e) => set("matchBy", e.target.value as Settings["matchBy"])}>
            <option value="email">{t("admin.hr.matchEmail")}</option>
            <option value="employee_number" disabled={!settings.fieldMappings.employeeNumber}>
              {t("admin.hr.matchNumber")}
            </option>
          </Select>
        </Field>
        <Field label={t("admin.hr.teamsFrom")}>
          <Select
            value={settings.teamsFrom ?? ""}
            onChange={(e) => set("teamsFrom", (e.target.value || null) as Settings["teamsFrom"])}
          >
            <option value="">{t("admin.hr.noTeams")}</option>
            <option value="department">{t("admin.hr.fields.department")}</option>
            <option value="location">{t("admin.hr.fields.location")}</option>
          </Select>
        </Field>
        <Field label={t("admin.hr.syncHour")}>
          <Select value={settings.syncHour} onChange={(e) => set("syncHour", Number(e.target.value))}>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {`${String(h).padStart(2, "0")}:00`}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label={t("admin.hr.timeZone")} hint={t("admin.hr.timeZoneHint")}>
        <Input
          value={settings.syncTimeZone}
          placeholder="Europe/Berlin"
          onChange={(e) => set("syncTimeZone", e.target.value)}
        />
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={settings.createPeople}
          onChange={(e) => set("createPeople", e.target.checked)}
        />
        {t("admin.hr.createPeople")}
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={settings.deactivate}
          onChange={(e) => set("deactivate", e.target.checked)}
        />
        {t("admin.hr.deactivate")}
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={settings.enabled}
          onChange={(e) => set("enabled", e.target.checked)}
        />
        {t("admin.hr.enabled")}
      </label>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {t("admin.hr.saveAndCheck")}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
          {t("common.cancel")}
        </Button>
      </div>
    </>
  );
}
