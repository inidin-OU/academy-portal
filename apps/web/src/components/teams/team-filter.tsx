"use client";

import { TeamSource, type TeamSummary } from "@academy/contracts";
import { Select } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

/** Teams list filter: empty shows all, a source shows that source's teams, "syncError" the failed syncs. */
export type TeamFilterValue = "" | TeamSource | "syncError";

export const teamPasses = (team: TeamSummary, filter: TeamFilterValue) =>
  !filter || (filter === "syncError" ? !!team.syncError : team.source === filter);

/** How a team's source reads on its badge and in the filter. */
export function useTeamSourceName() {
  const { t } = useI18n();
  return (source: TeamSource) =>
    (
      ({
        manual: t("admin.teams.sourceManual"),
        entra: "Entra",
        google: "Google",
        scim: "SCIM",
        hr: "HR",
        rule: t("rules.teamBadge"),
      }) as Record<TeamSource, string>
    )[source];
}

/** Admin → Teams: the filter above the list, by source or by "sync failed". */
export function TeamFilter({
  teams,
  value,
  onChange,
}: {
  teams: TeamSummary[];
  value: TeamFilterValue;
  onChange: (v: TeamFilterValue) => void;
}) {
  const { t } = useI18n();
  const sourceName = useTeamSourceName();
  // Only the sources there are: an organisation without a directory doesn't see Entra or SCIM.
  const sources = TeamSource.options.filter((s) => teams.some((team) => team.source === s));
  const failed = teams.some((team) => team.syncError);
  if (sources.length < 2 && !failed) return null;
  return (
    <Select
      value={value}
      onChange={(e) => onChange(e.target.value as TeamFilterValue)}
      aria-label={t("admin.teams.filterLabel")}
      className="!w-auto"
      data-testid="team-filter"
    >
      <option value="">{t("admin.teams.filterAll")}</option>
      {sources.map((s) => (
        <option key={s} value={s}>
          {sourceName(s)}
        </option>
      ))}
      {failed && <option value="syncError">{t("admin.teams.filterSyncError")}</option>}
    </Select>
  );
}
