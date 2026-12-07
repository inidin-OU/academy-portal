"use client";

import { useMemo, useState } from "react";
import type { OrderView } from "@academy/contracts";
import { Badge, Button, Select } from "@/components/ui";
import { ListToolbar, SummaryList, SummaryRow, matches } from "@/components/summary-list";
import { useI18n } from "@/lib/i18n";
import { ORDER_TONES, OrderDialog } from "@/components/sales/order-dialog";

const PAGE = 50;
const STATUSES = ["paid", "pending", "refunded", "expired", "failed"] as const;
const PERIODS = { all: 0, d30: 30, d365: 365 } as const;
type Period = keyof typeof PERIODS;
type Kind = "" | "course" | "live";

/** Whether an order lies in the period, by the day it was paid (or placed). */
const within = (o: OrderView, period: Period) =>
  period === "all" || Date.now() - new Date(o.paidAt ?? o.createdAt).getTime() <= PERIODS[period] * 86_400_000;

const kindOf = (o: OrderView): Kind => (o.liveSessionId ? "live" : "course");

/**
 * Sales → Sales: every order as one row (lists as rows), with search by buyer or
 * course, filters by period, state and what was sold, and 50 at a time. A row opens the order.
 */
export function OrdersList({ orders }: { orders: OrderView[] }) {
  const { t, number, dateTime } = useI18n();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState<Kind>("");
  const [period, setPeriod] = useState<Period>("all");
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<OrderView | null>(null);
  const shown = useMemo(
    () =>
      orders.filter(
        (o) =>
          (!status || o.status === status) &&
          (!kind || kindOf(o) === kind) &&
          within(o, period) &&
          matches(search, o.buyer, o.email, o.courseTitle),
      ),
    [orders, search, status, kind, period],
  );
  const money = (o: OrderView) =>
    number(o.amountCents / 100, { style: "currency", currency: o.currency.toUpperCase() });
  // A new search or filter starts at the first page again.
  const narrow =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setLimit(PAGE);
    };

  return (
    <div className="space-y-3">
      <ListToolbar
        search={search}
        onSearch={narrow(setSearch)}
        searchLabel={t("admin.sales.search")}
        count={orders.length}
        shown={shown.length}
        filters={
          <>
            <Select
              value={period}
              onChange={(e) => narrow(setPeriod)(e.target.value as Period)}
              aria-label={t("admin.sales.periodLabel")}
              className="!w-auto"
            >
              {(Object.keys(PERIODS) as Period[]).map((p) => (
                <option key={p} value={p}>
                  {t(`admin.sales.period.${p}`)}
                </option>
              ))}
            </Select>
            <Select
              value={status}
              onChange={(e) => narrow(setStatus)(e.target.value)}
              aria-label={t("admin.sales.colStatus")}
              className="!w-auto"
            >
              <option value="">{t("admin.sales.allStatuses")}</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`admin.sales.status.${s}`)}
                </option>
              ))}
            </Select>
            <Select
              value={kind}
              onChange={(e) => narrow(setKind)(e.target.value as Kind)}
              aria-label={t("admin.sales.colKind")}
              className="!w-auto"
            >
              <option value="">{t("admin.sales.allKinds")}</option>
              <option value="course">{t("admin.sales.kind.course")}</option>
              <option value="live">{t("admin.sales.kind.live")}</option>
            </Select>
          </>
        }
      />
      <SummaryList empty={t("admin.people.noMatch")} label={t("admin.sales.title")} testId="sales-orders">
        {shown.slice(0, limit).map((o) => (
          <SummaryRow
            key={o.id}
            testId="sales-order"
            title={o.courseTitle}
            meta={`${dateTime(o.paidAt ?? o.createdAt)} · ${o.buyer ?? o.email ?? t("admin.sales.unknownBuyer")}`}
            aside={
              <>
                <span className="text-sm tabular-nums">{money(o)}</span>
                <Badge tone={ORDER_TONES[o.status]}>{t(`admin.sales.status.${o.status}`)}</Badge>
              </>
            }
            onOpen={() => setOpen(o)}
          />
        ))}
      </SummaryList>
      {shown.length > limit && (
        <Button variant="secondary" onClick={() => setLimit((n) => n + PAGE)}>
          {t("admin.sales.showMore", { count: Math.min(PAGE, shown.length - limit) })}
        </Button>
      )}
      {open && <OrderDialog order={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
