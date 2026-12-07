"use client";

import type { HrIdentityField, IdentityManagement } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";

export function useIdentityFields(management?: IdentityManagement) {
  const { t, dateTime } = useI18n();
  const managed = (field: HrIdentityField) => management?.managedFields.includes(field) ?? false;
  const hint = (field: HrIdentityField) => {
    const source = management?.fieldSources[field];
    return (
      [
        managed(field) ? t("management.hrManaged") : null,
        source
          ? `${t("management.source")}: ${t(`management.${source.source}`)} · ${dateTime(source.updatedAt)}`
          : null,
      ]
        .filter(Boolean)
        .join(" · ") || undefined
    );
  };
  return { managed, hint };
}
