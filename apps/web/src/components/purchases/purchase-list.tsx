"use client";

import { useState } from "react";
import type { MyPurchase } from "@academy/contracts";
import { WithdrawHere } from "@/components/contracts";
import { ListToolbar } from "@/components/summary-list";
import { Badge, Button, Card, Select } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { dayIn } from "@/lib/time-zone";

const tones = { paid: "green", pending: "amber", expired: "slate", refunded: "brand", failed: "amber" } as const;

/** The year of a purchase in the viewer's zone, as its date is shown (ADR 0535 addendum Z6). */
const yearOf = (p: MyPurchase, zone: string) => dayIn(zone, new Date(p.paidAt ?? p.createdAt)).slice(0, 4);

/** One purchase: what, from whom, when, the amount, its state and invoice, and the withdrawal right at it. */
function PurchaseRow({
  p,
  busy,
  onDocument,
}: {
  p: MyPurchase;
  busy: string | null;
  onDocument: (p: MyPurchase) => void;
}) {
  const { t, number, date } = useI18n();
  const money = (cents: number) => number(cents / 100, { style: "currency", currency: p.currency.toUpperCase() });
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{p.item.title || t(`learn.purchases.kind.${p.item.kind}`)}</p>
        <p className="text-xs text-slate-500">
          {p.organisation.name} · {t(`learn.purchases.kind.${p.item.kind}`)} · {date(p.paidAt ?? p.createdAt)}
          {p.invoiceNumber && ` · ${t("learn.purchases.invoiceNumber", { number: p.invoiceNumber })}`}
          {p.dueAt && ` · ${t("vouchers.invoice.due", { date: date(p.dueAt) })}`}
        </p>
        {(p.discountCents > 0 || p.taxCents !== null) && (
          <p className="text-xs text-slate-500">
            {p.discountCents > 0 && t("learn.purchases.discount", { amount: money(p.discountCents) })}
            {p.discountCents > 0 && p.taxCents !== null && " · "}
            {p.taxCents !== null && t("learn.purchases.tax", { amount: money(p.taxCents) })}
          </p>
        )}
      </div>
      <div className="flex items-center gap-3">
        <span className="font-medium tabular-nums">{money(p.amountCents)}</span>
        <Badge tone={tones[p.status]}>{t(`admin.sales.status.${p.status}`)}</Badge>
        {p.document && (
          <Button variant="secondary" disabled={busy !== null} onClick={() => onDocument(p)}>
            {busy === p.id ? t("common.loading") : t("learn.purchases.document")}
          </Button>
        )}
      </div>
      {/* Withdrawing right at the purchase (ADR 0281): the organisation's name routes the declaration to it, the id names the order. */}
      {p.withdrawableUntil && (
        <div className="basis-full">
          <WithdrawHere
            contract="organisation"
            reference={`${p.organisation.name} · ${p.id}`}
            until={p.withdrawableUntil}
          />
        </div>
      )}
    </li>
  );
}

/**
 * The purchases, one line each, with a filter by organisation and by year above them once there is
 * more than one of either (filters above long lists). The filter only narrows the
 * list: every purchase that shows keeps its withdrawal button at it.
 */
export function PurchaseList({
  purchases,
  busy,
  onDocument,
}: {
  purchases: MyPurchase[];
  busy: string | null;
  onDocument: (p: MyPurchase) => void;
}) {
  const { t, zone } = useI18n();
  const [organisation, setOrganisation] = useState("");
  const [year, setYear] = useState("");
  const organisations = [...new Map(purchases.map((p) => [p.organisation.slug, p.organisation.name])).entries()];
  const years = [...new Set(purchases.map((p) => yearOf(p, zone)))].sort((a, b) => b.localeCompare(a));
  const shown = purchases.filter(
    (p) => (!organisation || p.organisation.slug === organisation) && (!year || yearOf(p, zone) === year),
  );
  const filters = (
    <>
      {organisations.length > 1 && (
        <Select
          value={organisation}
          onChange={(e) => setOrganisation(e.target.value)}
          aria-label={t("learn.purchases.filter.organisation")}
          className="!w-auto"
        >
          <option value="">{t("learn.purchases.filter.allOrganisations")}</option>
          {organisations.map(([slug, name]) => (
            <option key={slug} value={slug}>
              {name}
            </option>
          ))}
        </Select>
      )}
      {years.length > 1 && (
        <Select
          value={year}
          onChange={(e) => setYear(e.target.value)}
          aria-label={t("learn.purchases.filter.year")}
          className="!w-auto"
        >
          <option value="">{t("learn.purchases.filter.allYears")}</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </Select>
      )}
    </>
  );
  return (
    <>
      {(organisations.length > 1 || years.length > 1) && (
        <ListToolbar filters={filters} count={purchases.length} shown={shown.length} />
      )}
      <Card className="p-0">
        <ul className="divide-y divide-slate-100 dark:divide-slate-800" data-testid="purchases">
          {shown.map((p) => (
            <PurchaseRow key={p.id} p={p} busy={busy} onDocument={onDocument} />
          ))}
        </ul>
      </Card>
    </>
  );
}
