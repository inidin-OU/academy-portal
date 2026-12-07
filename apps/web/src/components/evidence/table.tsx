"use client";
/**
 * The list of evidence on the evidence page: who, which training, when, its status, and paging by a hundred. Its own
 * part so the page keeps the list state and the filters.
 */
import type { Dispatch, SetStateAction } from "react";
import type { ExternalEvidence } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Badge, Button, Card } from "@/components/ui";
import { cell } from "./shared";

/** The filters of the list; `offset` pages through it. */
type Filters = { userId: string; status: string; offset: number };

/** The evidence table; a title opens that piece of evidence through `open`. */
export function EvidenceTable({
  list,
  total,
  filters,
  setFilters,
  busy,
  open,
}: {
  list: ExternalEvidence[];
  total: number;
  filters: Filters;
  setFilters: Dispatch<SetStateAction<Filters>>;
  busy: boolean;
  open: (id: string) => void;
}) {
  const { t, day } = useI18n();
  return (
    <Card className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="mb-3 text-left">{t("common.items", { count: total })}</caption>
        <thead>
          <tr>
            {(["person", "training", "completedOn", "status"] as const).map((k) => (
              <th key={k} className={cell}>
                {t(`evidence.${k}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {list.map((item) => (
            <tr key={item.id} className="border-t border-slate-200 dark:border-slate-800">
              <td className={cell}>{item.person}</td>
              <td className={cell}>
                <button className="text-brand-600 underline" disabled={busy} onClick={() => open(item.id)}>
                  {item.title}
                </button>
                <p className="text-slate-500">{item.provider}</p>
              </td>
              <td className={cell}>{day(item.completedOn)}</td>
              <td className={cell}>
                <Badge tone={item.status === "approved" ? "green" : item.status === "submitted" ? "amber" : "slate"}>
                  {t(`evidence.${item.status}`)}
                </Badge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!list.length && <p className="py-4 text-slate-500">{t("evidence.empty")}</p>}
      <div className="mt-3 flex gap-2">
        <Button
          variant="secondary"
          disabled={busy || !filters.offset}
          onClick={() => setFilters({ ...filters, offset: Math.max(0, filters.offset - 100) })}
        >
          {t("common.back")}
        </Button>
        <Button
          variant="secondary"
          disabled={busy || filters.offset + 100 >= total}
          onClick={() => setFilters({ ...filters, offset: filters.offset + 100 })}
        >
          {t("common.next")}
        </Button>
      </div>
    </Card>
  );
}
