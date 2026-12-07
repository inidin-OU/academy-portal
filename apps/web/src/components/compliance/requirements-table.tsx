"use client";

import { useState } from "react";
import type { ComplianceRequirement, TrainingState } from "@academy/contracts";
import { ListToolbar } from "@/components/summary-list";
import { Button, Card, Select } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

/**
 * The required trainings, one row each with done / open / overdue, and above them a filter by team
 * and "overdue only" (filters above long lists). A row opens its people; the export
 * takes the rows shown.
 */
export function RequirementsTable({
  requirements,
  selected,
  onOpen,
  onExport,
}: {
  requirements: ComplianceRequirement[];
  selected: string | null;
  onOpen: (id: string) => void;
  onExport: (shown: ComplianceRequirement[]) => void;
}) {
  const { t } = useI18n();
  const [team, setTeam] = useState("");
  const [overdue, setOverdue] = useState(false);
  const teams = [...new Map(requirements.map((q) => [q.team.id, q.team.name])).entries()];
  const shown = requirements.filter((q) => (!team || q.team.id === team) && (!overdue || q.counts.overdue > 0));
  const stateLabel = (s: TrainingState) => t(`home.trainings.state.${s}`);
  const filters = (
    <>
      {teams.length > 1 && (
        <Select
          value={team}
          onChange={(e) => setTeam(e.target.value)}
          aria-label={t("analytics.compliance.team")}
          className="!w-auto"
        >
          <option value="">{t("analytics.compliance.allTeams")}</option>
          {teams.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </Select>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={overdue} onChange={(e) => setOverdue(e.target.checked)} />
        {t("analytics.compliance.overdueOnly")}
      </label>
    </>
  );
  return (
    <Card className="space-y-3 p-0 sm:p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
        <h2 className="font-semibold">{t("analytics.compliance.requirements")}</h2>
        {shown.length > 0 && (
          <Button variant="secondary" onClick={() => onExport(shown)}>
            {t("analytics.compliance.export")}
          </Button>
        )}
      </div>
      {requirements.length === 0 && (
        <p className="px-5 pb-5 text-sm text-slate-500">{t("analytics.compliance.none")}</p>
      )}
      {requirements.length > 0 && (
        <div className="px-5" data-testid="compliance-filter">
          <ListToolbar filters={filters} count={requirements.length} shown={shown.length} />
        </div>
      )}
      {requirements.length > 0 && shown.length === 0 && (
        <p className="px-5 pb-5 text-sm text-slate-500">{t("analytics.compliance.noMatch")}</p>
      )}
      {shown.length > 0 && (
        <div className="max-w-full overflow-x-auto pb-2">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2 pl-5 font-medium">{t("analytics.compliance.team")}</th>
                <th className="px-3 py-2 font-medium">{t("analytics.compliance.course")}</th>
                <th className="px-3 py-2 font-medium">{t("analytics.compliance.kind")}</th>
                {(["done", "open", "overdue"] as const).map((s) => (
                  <th key={s} className="px-3 py-2 text-right font-medium">
                    {stateLabel(s)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {shown.map((q) => (
                <tr
                  key={q.requirementId}
                  className={`cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900 ${selected === q.requirementId ? "bg-slate-50 dark:bg-slate-900" : ""}`}
                  onClick={() => onOpen(q.requirementId)}
                  data-testid="compliance-requirement"
                >
                  <td className="px-3 py-2.5 pl-5 font-medium">{q.team.name}</td>
                  <td className="px-3 py-2.5">{q.course.title}</td>
                  <td className="px-3 py-2.5 text-slate-500">
                    {t(`admin.teams.kind.${q.kind}`)}
                    {q.recurMonths ? ` · ${t("admin.teams.every", { months: q.recurMonths })}` : ""}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                    {q.counts.done}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{q.counts.open}</td>
                  <td
                    className={`px-3 py-2.5 text-right tabular-nums ${q.counts.overdue ? "font-semibold text-amber-700 dark:text-amber-400" : ""}`}
                  >
                    {q.counts.overdue}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
