"use client";

import { useEffect, useState } from "react";
import type { CommissionInvoiceView, MarketplaceBalance, MarketplaceStatementView } from "@academy/contracts";
import { Badge, Button, ErrorText } from "@/components/ui";
import { PanelFrame } from "@/components/payments/panel-frame";
import { api, saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { OrganisationPayouts } from "@/components/marketplace-runs";
import { SellerReport } from "@/components/seller-report";

const money = (cents: number, currency: string, locale: string) =>
  new Intl.NumberFormat(locale, { style: "currency", currency: currency.toUpperCase() }).format(cents / 100);

/** Held, available and total share, side by side. */
function BalanceTiles({ b }: { b: MarketplaceBalance }) {
  const { t, locale } = useI18n();
  const tiles = [
    ["held", b.heldCents],
    ["available", b.availableCents],
    ["total", b.totalCents],
  ] as const;
  return (
    <dl className="grid gap-3 sm:grid-cols-3">
      {tiles.map(([k, v]) => (
        <div key={k} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
          <dt className="text-xs text-slate-500">{t(`marketplaceStatement.balance.${k}`)}</dt>
          <dd className={`text-lg font-semibold tabular-nums ${v < 0 ? "text-rose-700 dark:text-rose-300" : ""}`}>
            {money(v, b.currency, locale)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Admin → Sales → Marktplatz-Abrechnung (ADR 0205): what the organisation is owed from sales
 * through the platform's marketplace, on which terms, and every sale and refund. Shown once the
 * platform lets the organisation sell through it, or while entries exist.
 */
export function MarketplaceStatement({ token, version = 0 }: { token: string; version?: number }) {
  const { t, locale, dateTime } = useI18n();
  const errorText = useErrorText();
  const [s, setS] = useState<MarketplaceStatementView | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Read again when the seller data below changed (`version`): it says what is still missing.
  useEffect(() => {
    api.marketplaceStatement(token).then(setS, (e) => setError(errorText(e)));
    // errorText is recreated every render.
  }, [token, version, errorText]);
  if (error) return <ErrorText error={error} />;
  if (!s || (!s.terms && s.entries.length === 0)) return null;
  const c = s.balance.currency;

  return (
    <PanelFrame
      id="statement"
      testId="marketplace-statement"
      className="space-y-4"
      title={t("marketplaceStatement.title")}
      meta={`${t("marketplaceStatement.balance.available")}: ${money(s.balance.availableCents, c, locale)}`}
      state={s.sellsThrough && <Badge tone="green">{t("marketplaceStatement.sellsThrough")}</Badge>}
    >
      {s.terms && (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t(`marketplaceStatement.terms.${s.terms.saleModel}`)}{" "}
          {t("marketplaceStatement.terms.commission", {
            percent: String(s.terms.commissionBps / 100),
            fixed: money(s.terms.commissionFixedCents, c, locale),
            days: String(s.terms.holdDays),
          })}
        </p>
      )}
      <BalanceTiles b={s.balance} />
      {s.balance.availableCents < 0 && (
        <p className="text-sm text-rose-700 dark:text-rose-300" role="note">
          {t("marketplaceStatement.negative", { amount: money(-s.balance.availableCents, c, locale) })}
        </p>
      )}
      {(s.seller.missing.length > 0 || s.seller.selfBillingNeeded) && (
        <p className="text-sm text-amber-700 dark:text-amber-300" role="note">
          {s.seller.missing.length > 0 &&
            t("marketplaceStatement.sellerMissing", {
              fields: s.seller.missing.map((f) => t(`marketplaceSeller.fields.${f}`)).join(", "),
            })}{" "}
          {s.seller.selfBillingNeeded && t("marketplaceStatement.selfBillingMissing")}
        </p>
      )}
      <p className="text-xs text-slate-500">{t("marketplaceStatement.payoutsLater")}</p>
      <OrganisationPayouts token={token} />
      <CommissionInvoices token={token} />
      <SellerReport token={token} />
      {s.entries.length === 0 ? (
        <p className="text-sm text-slate-500">{t("marketplaceStatement.noEntries")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500">
              <tr>
                <th className="py-1 pr-3 font-medium">{t("marketplaceStatement.cols.date")}</th>
                <th className="py-1 pr-3 font-medium">{t("marketplaceStatement.cols.item")}</th>
                <th className="py-1 pr-3 text-right font-medium">{t("marketplaceStatement.cols.gross")}</th>
                <th className="py-1 pr-3 text-right font-medium">{t("marketplaceStatement.cols.tax")}</th>
                <th className="py-1 pr-3 text-right font-medium">{t("marketplaceStatement.cols.commission")}</th>
                <th className="py-1 pr-3 text-right font-medium">{t("marketplaceStatement.cols.share")}</th>
                <th className="py-1 font-medium">{t("marketplaceStatement.cols.available")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {s.entries.map((e) => (
                <tr key={e.id}>
                  <td className="py-1.5 pr-3 whitespace-nowrap">{dateTime(e.occurredAt)}</td>
                  <td className="py-1.5 pr-3">
                    <span className="text-xs text-slate-500">{t(`marketplaceStatement.kinds.${e.kind}`)}</span>{" "}
                    {e.item ?? "–"}
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{money(e.grossCents, e.currency, locale)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{money(e.taxCents, e.currency, locale)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">
                    {money(e.commissionCents, e.currency, locale)}
                  </td>
                  <td className="py-1.5 pr-3 text-right font-medium tabular-nums">
                    {money(e.shareCents, e.currency, locale)}
                  </td>
                  <td className="py-1.5 whitespace-nowrap text-xs text-slate-500">
                    {e.kind === "sale" || e.kind === "opening" ? dateTime(e.availableAt) : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PanelFrame>
  );
}

/** Admin → Sales: the platform's monthly commission invoices for sales as seller (ADR 0205). */
function CommissionInvoices({ token }: { token: string }) {
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [rows, setRows] = useState<CommissionInvoiceView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.marketplaceCommissionInvoices(token).then(
      (r) => setRows(r.invoices),
      (e) => setError(errorText(e)),
    );
    // errorText is recreated every render.
  }, [token, errorText]);
  if (error) return <ErrorText error={error} />;
  if (!rows || rows.length === 0) return null;
  return (
    <div className="space-y-2" data-testid="commission-invoices">
      <h3 className="text-sm font-medium">{t("marketplaceStatement.commissionTitle")}</h3>
      <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
        {rows.map((r) => (
          <li key={`${r.month}:${r.number ?? r.corrects ?? ""}`} className="flex flex-wrap items-center gap-2 py-1.5">
            <span>{r.month}</span>
            <span className="tabular-nums">{money(r.grossCents, r.currency, locale)}</span>
            {/* A corrective invoice for sales reported after the month's invoice (ADR 0552): issued by the next run. */}
            {r.corrects ? (
              r.number ? (
                <Button
                  variant="ghost"
                  onClick={() =>
                    api.file(token, `/v1/admin/marketplace/commission-invoices/${r.month}/${r.number}`).then(
                      (b) => saveBlob(b, `${r.number}.pdf`),
                      (e) => setError(errorText(e)),
                    )
                  }
                >
                  {t("marketplaceStatement.commissionCorrection", { number: r.number, corrects: r.corrects })}
                </Button>
              ) : (
                <span className="text-xs text-slate-500">
                  {t("marketplaceStatement.commissionCorrectionPending", { corrects: r.corrects })}
                </span>
              )
            ) : /* The server says when a month is over: at its end in the company's zone (ADR 0535). */
            r.number || r.issuable ? (
              <Button
                variant="ghost"
                onClick={() =>
                  api
                    .file(
                      token,
                      `/v1/admin/marketplace/commission-invoices/${r.month}${r.number ? `/${r.number}` : ""}`,
                    )
                    .then(
                      (b) => saveBlob(b, `${r.number ?? r.month}.pdf`),
                      (e) => setError(errorText(e)),
                    )
                }
              >
                {/* Below nothing a month's own document is a credit note (ADR 0552 addendum). */}
                {r.number
                  ? t(
                      r.grossCents < 0
                        ? "marketplaceStatement.commissionCredit"
                        : "marketplaceStatement.commissionInvoice",
                      {
                        number: r.number,
                      },
                    )
                  : t(
                      r.grossCents < 0
                        ? "marketplaceStatement.commissionIssueCredit"
                        : "marketplaceStatement.commissionIssue",
                    )}
              </Button>
            ) : (
              <span className="text-xs text-slate-500">
                {r.issuableFrom && r.issuableFrom.slice(0, 7) > r.month
                  ? t("marketplaceStatement.commissionFrom", { day: r.issuableFrom })
                  : t("marketplaceStatement.commissionRunning")}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
