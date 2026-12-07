"use client";

import { useEffect, useState } from "react";
import type { SellerQuarter, SellerReportView } from "@academy/contracts";
import { Button, ErrorText } from "@/components/ui";
import { api, saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

const money = (cents: number, currency: string, locale: string) =>
  new Intl.NumberFormat(locale, { style: "currency", currency: currency.toUpperCase() }).format(cents / 100);

const sum = (qs: SellerQuarter[]) =>
  qs.reduce(
    (a, q) => ({
      grossCents: a.grossCents + q.grossCents,
      considerationCents: a.considerationCents + q.considerationCents,
      feesCents: a.feesCents + q.feesCents,
      taxCents: a.taxCents + q.taxCents,
      activities: a.activities + q.activities,
    }),
    { grossCents: 0, considerationCents: 0, feesCents: 0, taxCents: 0, activities: 0 },
  );

/** The yearly sellers' report (ADR 0205): the organisation's own copy per quarter. */
export function SellerReport({ token }: { token: string }) {
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  // No year chosen: the server's default, the company's year before this one (ADR 0535, stage 3), not the browser's.
  const [chosen, setChosen] = useState<number | null>(null);
  const [view, setView] = useState<SellerReportView | null>(null);
  const [years, setYears] = useState<{ current: number; shown: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setView(null);
    api.marketplaceSellerReport(token, chosen).then(
      (v) => {
        setView(v);
        setYears({ current: v.currentYear, shown: v.year });
      },
      (e) => setError(errorText(e)),
    );
    // errorText is recreated every render.
  }, [token, chosen, errorText]);
  const year = chosen ?? years?.shown ?? null;
  const thisYear = years?.current ?? null;
  const save = (ext: "csv") =>
    api.file(token, `/v1/admin/marketplace/seller-report.${ext}?year=${year}`).then(
      (b) => saveBlob(b, `seller-report-${year}.${ext}`),
      (e) => setError(errorText(e)),
    );
  // The organisation's copy shows only once there was something to report.
  if (view && view.sellers.length === 0 && chosen === null) return null;
  if (year === null || thisYear === null) return null;

  return (
    <div className="space-y-2" data-testid="seller-report">
      <h3 className="text-sm font-medium">{t("marketplaceStatement.report.title")}</h3>
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm">
          {t("marketplaceStatement.report.year")}{" "}
          <select
            className="ml-1 rounded border border-slate-300 bg-transparent px-1.5 py-0.5 dark:border-slate-700"
            value={year}
            onChange={(e) => setChosen(Number(e.target.value))}
          >
            {[0, 1, 2, 3, 4].map((d) => (
              <option key={d} value={thisYear - d}>
                {thisYear - d}
              </option>
            ))}
          </select>
        </label>
        {view && view.sellers.length > 0 && (
          <span className="ml-auto flex gap-2">
            <Button variant="ghost" onClick={() => save("csv")}>
              {t("marketplaceStatement.report.csv")}
            </Button>
          </span>
        )}
      </div>
      {!view ? null : view.sellers.length === 0 ? (
        <p className="text-sm text-slate-500">{t("marketplaceStatement.report.none")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500">
                <th className="py-1 pr-3 font-medium">{t("marketplaceStatement.report.quarter")}</th>
                <th className="py-1 pr-3 text-right font-medium">{t("marketplaceStatement.cols.gross")}</th>
                <th className="py-1 pr-3 text-right font-medium">{t("marketplaceStatement.report.consideration")}</th>
                <th className="py-1 pr-3 text-right font-medium">{t("marketplaceStatement.cols.commission")}</th>
                <th className="py-1 pr-3 text-right font-medium">{t("marketplaceStatement.cols.tax")}</th>
                <th className="py-1 pr-3 text-right font-medium">{t("marketplaceStatement.report.activities")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {view.sellers.flatMap((s) => [
                ...s.quarters.map((q, i) => (
                  <tr key={i}>
                    <td className="py-1.5 pr-3">Q{i + 1}</td>
                    <Cells q={q} currency={s.currency} locale={locale} />
                  </tr>
                )),
                <tr key="year" className="font-medium">
                  <td className="py-1.5 pr-3">{year}</td>
                  <Cells q={sum(s.quarters)} currency={s.currency} locale={locale} />
                </tr>,
              ])}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-slate-500">{t("marketplaceStatement.report.noteOrganisation")}</p>
      <ErrorText error={error} />
    </div>
  );
}

function Cells({ q, currency, locale }: { q: SellerQuarter; currency: string; locale: string }) {
  return (
    <>
      <td className="py-1.5 pr-3 text-right tabular-nums">{money(q.grossCents, currency, locale)}</td>
      <td className="py-1.5 pr-3 text-right font-medium tabular-nums">
        {money(q.considerationCents, currency, locale)}
      </td>
      <td className="py-1.5 pr-3 text-right tabular-nums">{money(q.feesCents, currency, locale)}</td>
      <td className="py-1.5 pr-3 text-right tabular-nums">{money(q.taxCents, currency, locale)}</td>
      <td className="py-1.5 pr-3 text-right tabular-nums">{q.activities}</td>
    </>
  );
}
