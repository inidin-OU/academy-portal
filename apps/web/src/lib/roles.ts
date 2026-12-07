"use client";

import { rolesOf, type RoleHolder } from "@academy/contracts";
import { useI18n } from "./i18n";

/** A person's roles in the interface language, e.g. "Trainer, Mentor". */
export function useRoleNames() {
  const { maybe } = useI18n();
  return (who: RoleHolder | null | undefined) =>
    rolesOf(who)
      .map((r) => maybe(`common.roles.${r}`) ?? r)
      .join(", ");
}
