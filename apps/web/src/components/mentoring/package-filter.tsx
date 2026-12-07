"use client";

import { useState } from "react";
import type { MentoringPackage } from "@academy/contracts";
import { Select } from "@/components/ui";
import { ListToolbar } from "@/components/summary-list";
import { useI18n } from "@/lib/i18n";

type Pkg = MentoringPackage & { mentorName?: string };
type State = "all" | "active" | "inactive";

/**
 * Administration → Mentoring: every mentor's packages, narrowed to active or inactive ones and to
 * one mentor. Returns the packages left and the filter row to show above them.
 */
export function usePackageFilter(list: Pkg[] | null, on: boolean) {
  const { t } = useI18n();
  const [state, setState] = useState<State>("all");
  const [mentor, setMentor] = useState("");
  const all = list ?? [];
  const shown = on
    ? all.filter((p) => (state === "all" || p.active === (state === "active")) && (!mentor || p.mentorId === mentor))
    : all;
  const mentors = [...new Map(all.map((p) => [p.mentorId, p.mentorName ?? p.mentorId])).entries()].sort((a, b) =>
    a[1].localeCompare(b[1]),
  );
  const toolbar =
    on && all.length > 0 ? (
      <ListToolbar
        count={all.length}
        shown={shown.length}
        filters={
          <>
            <Select
              value={state}
              onChange={(e) => setState(e.target.value as State)}
              aria-label={t("mentoring.packages.filter.state")}
              className="!w-auto"
              data-testid="packages-filter-state"
            >
              <option value="all">{t("mentoring.packages.filter.all")}</option>
              <option value="active">{t("mentoring.packages.filter.active")}</option>
              <option value="inactive">{t("mentoring.packages.inactive")}</option>
            </Select>
            {mentors.length > 1 && (
              <Select
                value={mentor}
                onChange={(e) => setMentor(e.target.value)}
                aria-label={t("mentoring.packages.filter.mentor")}
                className="!w-auto"
                data-testid="packages-filter-mentor"
              >
                <option value="">{t("mentoring.packages.filter.allMentors")}</option>
                {mentors.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </Select>
            )}
          </>
        }
      />
    ) : null;
  return { shown, toolbar };
}
