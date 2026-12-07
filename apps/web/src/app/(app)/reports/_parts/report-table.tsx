"use client";
/**
 * The table of a training report, one page of it at a time: groups for the compliance report, people otherwise.
 * Its own part so the reports page keeps only the state around it.
 */
import type { TrainingReport } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { PersonDue, type usePersonDay } from "@/components/person-due";
import { Badge } from "@/components/ui";

/** Rows of a report shown on one page of the table. */
export const pageSize = 100;
const cell = "px-3 py-2 text-left align-top";

/** One page of the report's rows; days are shown in each person's own time zone through `theirDay`. */
export function ReportTable({
  report,
  page,
  theirDay,
}: {
  report: TrainingReport;
  page: number;
  theirDay: ReturnType<typeof usePersonDay>;
}) {
  const { t, number } = useI18n();
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{t(`reports.${report.settings.kind}`)}</caption>
        {report.settings.kind === "compliance" ? (
          <>
            <thead>
              <tr>
                {(["group", "total", "done", "open", "overdue", "rate"] as const).map((key) => (
                  <th scope="col" className={cell} key={key}>
                    {t(`reports.${key}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.groups.slice(page * pageSize, (page + 1) * pageSize).map((g) => (
                <tr key={g.key} className="border-t border-slate-200 dark:border-slate-800">
                  <th scope="row" className={cell}>
                    {g.label ?? t("reports.none")}
                  </th>
                  <td className={cell}>{number(g.total)}</td>
                  <td className={cell}>{number(g.done)}</td>
                  <td className={cell}>{number(g.open)}</td>
                  <td className={cell}>{number(g.overdue)}</td>
                  <td className={cell}>{number(g.completionRate, { style: "percent", maximumFractionDigits: 1 })}</td>
                </tr>
              ))}
            </tbody>
          </>
        ) : (
          <>
            <thead>
              <tr>
                {(
                  ["name", "team", "course", "department", "manager", "state", "due", "completed", "valid"] as const
                ).map((key) => (
                  <th scope="col" className={cell} key={key}>
                    {t(`reports.${key}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.rows.slice(page * pageSize, (page + 1) * pageSize).map((r) => (
                <tr key={`${r.userId}:${r.requirementId}`} className="border-t border-slate-200 dark:border-slate-800">
                  <th scope="row" className={cell}>
                    {r.name}
                    <span className="block font-normal text-slate-500">{r.email}</span>
                  </th>
                  <td className={cell}>{r.team}</td>
                  <td className={cell}>{r.course}</td>
                  <td className={cell}>{r.department ?? t("reports.none")}</td>
                  <td className={cell}>{r.manager ?? t("reports.none")}</td>
                  <td className={cell}>
                    <Badge tone={r.state === "overdue" ? "amber" : r.state === "done" ? "green" : "slate"}>
                      {t(`management.${r.state}`)}
                    </Badge>
                  </td>
                  <td className={cell}>{r.dueAt ? <PersonDue at={r.dueAt} zone={r.timeZone} /> : "—"}</td>
                  <td className={cell}>{theirDay(r.completedAt, r.timeZone)}</td>
                  <td className={cell}>{theirDay(r.validUntil, r.timeZone)}</td>
                </tr>
              ))}
            </tbody>
          </>
        )}
      </table>
    </div>
  );
}
