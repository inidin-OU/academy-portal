"use client";

/** Step 2 of the HR settings: the fields the HR system owns and where each is read from. */
import { hrFields, hrIdentityFields, hrMappedFields } from "@academy/contracts";
import { Button, Field, Input, Select } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { FormStep } from "./form-step";
import { HR_NAMES } from "./hr-names";
import type { HrConnection, HrForm } from "./use-hr-connection";

/** The fields the HR system owns. */
export function HrOwnedFields({ f }: { f: HrForm }) {
  const { t } = useI18n();
  const { settings, set } = f;
  return (
    <>
      <FormStep n={2} title={t("admin.hr.steps.fields")} />
      <fieldset className="space-y-1 text-sm">
        <legend className="mb-1 font-medium">{t("admin.hr.ownedFields")}</legend>
        <p className="text-xs text-slate-500">{t("admin.hr.ownedFieldsHint")}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {hrFields.map((f) => (
            <label key={f} className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={settings.ownedFields.includes(f)}
                disabled={f === "employeeNumber" && !settings.fieldMappings.employeeNumber}
                onChange={(e) =>
                  set(
                    "ownedFields",
                    e.target.checked ? [...settings.ownedFields, f] : settings.ownedFields.filter((x) => x !== f),
                  )
                }
              />
              {t(`admin.hr.fields.${f}`)}
            </label>
          ))}
          {hrIdentityFields.map((f) => (
            <label key={f} className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={settings.identityOwnedFields.includes(f)}
                onChange={(e) =>
                  set(
                    "identityOwnedFields",
                    e.target.checked
                      ? [...settings.identityOwnedFields, f]
                      : settings.identityOwnedFields.filter((x) => x !== f),
                  )
                }
              />
              {t(`admin.hr.fields.${f}`)}
            </label>
          ))}
        </div>
        <p className="text-xs text-slate-500">{t("admin.hr.identityHint")}</p>
      </fieldset>
    </>
  );
}

/** Where each mapped field is read from in the source. */
export function HrFieldMappings({ f, c }: { f: HrForm; c: HrConnection }) {
  const { t } = useI18n();
  const { kind, settings, set } = f;
  const { connection, busy, sourceFields, loadFields } = c;
  return (
    <>
      <fieldset className="space-y-3 text-sm">
        <legend className="font-medium">{t("admin.hr.mappingTitle")}</legend>
        <p className="text-xs text-slate-500">
          {t(
            kind === "personio"
              ? "admin.hr.mappingHint"
              : kind === "file"
                ? "admin.hr.mappingHintColumns"
                : kind === "rest"
                  ? "admin.hr.mappingHintPaths"
                  : "admin.hr.mappingHintFields",
          )}
        </p>
        {connection && (
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void loadFields()}>
            {t("admin.hr.loadFields")}
          </Button>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {hrMappedFields.map((field) => {
            const mapping = settings.fieldMappings[field];
            return (
              <Field
                key={field}
                label={field === "endDate" ? t("admin.hr.endDate") : t(`admin.hr.fields.${field}`)}
                hint={
                  field === "managerId"
                    ? kind in HR_NAMES
                      ? t("admin.hr.managerMappingHint", { system: HR_NAMES[kind as keyof typeof HR_NAMES] })
                      : t("admin.hr.managerMappingHintGeneric")
                    : field === "status"
                      ? t("admin.hr.statusHint")
                      : undefined
                }
              >
                <div className="flex gap-2">
                  <Select
                    aria-label={t("admin.hr.attributeKind")}
                    value={mapping?.by ?? "standard"}
                    onChange={(e) => {
                      const next = { ...settings.fieldMappings };
                      if (e.target.value === "standard") {
                        delete next[field];
                        if (field === "employeeNumber") {
                          set(
                            "ownedFields",
                            settings.ownedFields.filter((f) => f !== "employeeNumber"),
                          );
                          set("matchBy", "email");
                        }
                      } else next[field] = { by: e.target.value as "id" | "global_id", key: mapping?.key ?? "" };
                      set("fieldMappings", next);
                    }}
                  >
                    <option value="standard">
                      {field === "employeeNumber" ? t("admin.hr.notMapped") : t("admin.hr.standardField")}
                    </option>
                    <option value="id">
                      {t(
                        kind === "personio"
                          ? "admin.hr.attributeId"
                          : kind === "file"
                            ? "admin.hr.columnName"
                            : kind === "rest"
                              ? "admin.hr.jsonPath"
                              : "admin.hr.fieldName",
                      )}
                    </option>
                    {kind === "personio" && <option value="global_id">{t("admin.hr.globalId")}</option>}
                  </Select>
                  {mapping && (
                    <Input
                      aria-label={t("admin.hr.attributeId")}
                      value={mapping.key}
                      required
                      list={`hr-fields-${field}`}
                      onChange={(e) =>
                        set("fieldMappings", {
                          ...settings.fieldMappings,
                          [field]: { ...mapping, key: e.target.value },
                        })
                      }
                    />
                  )}
                  <datalist id={`hr-fields-${field}`}>
                    {sourceFields
                      .filter((a) => mapping?.by !== "global_id" || a.globalId)
                      .map((a) => (
                        <option key={a.id} value={mapping?.by === "global_id" ? a.globalId! : a.id}>
                          {a.label}
                        </option>
                      ))}
                  </datalist>
                </div>
              </Field>
            );
          })}
        </div>
      </fieldset>
    </>
  );
}
