"use client";

import type { OrderView } from "@academy/contracts";
import { Badge } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { Fact, Facts } from "@/components/kit-views";
import { useI18n } from "@/lib/i18n";

export const ORDER_TONES = {
  paid: "green",
  pending: "amber",
  expired: "slate",
  refunded: "brand",
  failed: "amber",
} as const;

/** The buyer's waiver before paying (ADR 0254), as the sales list showed it under the status. */
export function WaiverText({ order: o }: { order: OrderView }) {
  const { t, dateTime } = useI18n();
  if (!o.waiverAt || !o.waiverKind) return <>–</>;
  // Both statements (ADR 0285): the consent and the acknowledgement, given together at waiverAt.
  if (o.waiverTwoStep) return <>{t("admin.sales.waiver.twoStep", { date: dateTime(o.waiverAt) })}</>;
  return (
    <>
      {t(`admin.sales.waiver.${o.waiverKind}`)} · {dateTime(o.waiverAt)}
    </>
  );
}

/** Sales → Sales → a row: one order with what was bought, the buyer, the amount, its state and the waiver. */
export function OrderDialog({ order: o, onClose }: { order: OrderView; onClose: () => void }) {
  const { t, number, dateTime } = useI18n();
  const money = number(o.amountCents / 100, { style: "currency", currency: o.currency.toUpperCase() });
  return (
    <FormDialog open onClose={onClose} title={o.courseTitle} intro={dateTime(o.paidAt ?? o.createdAt)} testId="order">
      <Facts>
        <Fact label={t("admin.sales.colKind")}>
          {t(o.liveSessionId ? "admin.sales.kind.live" : "admin.sales.kind.course")}
        </Fact>
        <Fact label={t("admin.sales.colBuyer")}>
          <span className="block break-words">{o.buyer ?? t("admin.sales.unknownBuyer")}</span>
          {o.email && <span className="block text-xs break-all text-slate-500">{o.email}</span>}
        </Fact>
        <Fact label={t("admin.sales.colAmount")}>
          <span className="tabular-nums">{money}</span>
        </Fact>
        <Fact label={t("admin.sales.colStatus")}>
          <Badge tone={ORDER_TONES[o.status]}>{t(`admin.sales.status.${o.status}`)}</Badge>
        </Fact>
        <Fact label={t("admin.sales.colOrdered")}>{dateTime(o.createdAt)}</Fact>
        <Fact label={t("admin.sales.colPaid")}>{o.paidAt ? dateTime(o.paidAt) : "–"}</Fact>
        <Fact label={t("admin.sales.colWaiver")}>
          <WaiverText order={o} />
        </Fact>
      </Facts>
    </FormDialog>
  );
}
