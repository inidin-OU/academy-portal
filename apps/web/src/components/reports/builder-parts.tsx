// The report builder's parts as plain render functions: the result grouped, the result's rows, and what a saved
// report says about itself (source, schedule, sharing, last and next mail).
import type { ReportDefinitionView, ReportResult, ReportValue, reportLabels } from "@academy/contracts";
import { Badge } from "@/components/ui";
import type { useI18n } from "@/lib/i18n";

/** The texts of the person's language. */
type T = ReturnType<typeof useI18n>["t"];
/** The report labels in the person's language. */
export type Labels = (typeof reportLabels)[keyof typeof reportLabels];

/** How the result's values are named and shown. */
export interface Shown {
  labels: Labels;
  number: ReturnType<typeof useI18n>["number"];
  columnLabel: (c: string) => string;
  stateLabel: (s: string) => string;
  show: (c: string, v: ReportValue) => string;
  cell: string;
}

/** The result grouped: per group its total, its count per state and its rate. */
export function groupsElement(result: ReportResult, { labels, number, columnLabel, stateLabel, show, cell }: Shown) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th scope="col" className={cell}>
              {columnLabel(result.spec.groupBy!)}
            </th>
            <th scope="col" className={cell}>
              {labels.total}
            </th>
            {Object.keys(result.counts).map((s) => (
              <th scope="col" key={s} className={cell}>
                {stateLabel(s)}
              </th>
            ))}
            <th scope="col" className={cell}>
              {labels.rate}
            </th>
          </tr>
        </thead>
        <tbody>
          {result.groups.map((g) => (
            <tr key={g.key} className="border-t border-slate-200 dark:border-slate-800">
              <th scope="row" className={cell}>
                {g.label === null ? labels.none : show(result.spec.groupBy!, g.label)}
              </th>
              <td className={cell}>{number(g.total)}</td>
              {Object.keys(result.counts).map((s) => (
                <td key={s} className={cell}>
                  {number(g.counts[s] ?? 0)}
                </td>
              ))}
              <td className={cell}>{number(g.rate, { style: "percent", maximumFractionDigits: 1 })}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One page of the result's rows. */
export function rowsElement(result: ReportResult, page: number, pageSize: number, s: Shown) {
  const { columnLabel, show, cell } = s;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr>
            {result.spec.columns.map((c) => (
              <th scope="col" key={c} className={cell}>
                {columnLabel(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {result.rows.slice(page * pageSize, (page + 1) * pageSize).map((r, i) => (
            <tr key={page * pageSize + i} className="border-t border-slate-200 dark:border-slate-800">
              {result.spec.columns.map((c) => (
                <td key={c} className={cell}>
                  {show(c, r[c] ?? null)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What a saved report says about itself: its source, schedule, sharing, owner, mails and last error. */
export function definitionFacts(
  t: T,
  d: ReportDefinitionView,
  { labels, dateTime }: { labels: Labels; dateTime: ReturnType<typeof useI18n>["dateTime"] },
) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{d.name}</span>
        <Badge>{labels.sources[d.spec.source]}</Badge>
        {d.cadence !== "none" && <Badge>{t(`reports.${d.cadence}`)}</Badge>}
        {d.shared && <Badge tone="green">{t("reports.builder.sharedBadge")}</Badge>}
        {!d.mine && <span className="text-xs text-slate-500">{t("reports.builder.by", { name: d.owner.name })}</span>}
      </div>
      {d.cadence !== "none" && (
        <p className="text-xs text-slate-500">
          {t("reports.last")}: {d.lastSentAt ? dateTime(d.lastSentAt) : t("reports.never")}
          {d.nextRunAt && (
            <>
              {" "}
              · {t("reports.next")}: {dateTime(d.nextRunAt)}
            </>
          )}
          {" · "}
          {d.recipients.map((r) => r.name).join(", ")}
        </p>
      )}
      {d.lastError && (
        <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
          {t(`reports.${d.lastError}`)}
        </p>
      )}
    </>
  );
}
