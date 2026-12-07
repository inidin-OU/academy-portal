"use client";

import Link from "next/link";
import type { CourseOfferPurchase } from "@academy/contracts";
import { WithdrawHere } from "@/components/contracts";
import { Fold, Folds } from "@/components/fold";
import { RedeemVoucher, VoucherLine } from "@/components/platform-voucher";
import { Badge, Button, Card } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

export type OfferAction = "refresh" | "cancel" | "billing";

/**
 * One bundle or subscription the person bought, as one row (lists as rows): its
 * title, price, state and what to do with it; what it includes and its payments folded under it.
 * The withdrawal button stays at the row (ADR 0281), next to the other buttons.
 */
export function OfferPurchaseRow({
  p,
  busy,
  onAction,
  onRedeem,
}: {
  p: CourseOfferPurchase;
  busy: boolean;
  onAction: (op: OfferAction) => void;
  onRedeem: (code: string) => void;
}) {
  const { t, number, dateTime } = useI18n();
  const recurring = p.offer.interval !== "once";
  return (
    <Card className="space-y-3" data-testid="offer-purchase">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold">{p.offer.title}</h3>
          <p className="text-sm text-slate-500">
            {number(p.offer.amountCents / 100, { style: "currency", currency: p.offer.currency.toUpperCase() })} ·{" "}
            {t(`offers.interval.${p.offer.interval}`)} · {p.organisation.name} · {dateTime(p.createdAt)}
          </p>
        </div>
        <Badge tone={p.access ? "green" : "amber"}>{t(`offers.status.${p.status}`)}</Badge>
      </div>
      {p.accessUntil && <p className="text-sm">{t("offers.paidThrough", { date: dateTime(p.accessUntil) })}</p>}
      {p.cancelAtPeriodEnd && (
        <p role="status" className="text-sm">
          {t("offers.cancellationScheduled")}
        </p>
      )}
      {p.syncError && <p className="text-sm text-amber-700">{t("offers.syncError")}</p>}
      {p.voucher ? (
        <VoucherLine voucher={{ ...p.voucher, until: null }} />
      ) : (
        recurring && p.status === "active" && !p.cancelAtPeriodEnd && <RedeemVoucher busy={busy} onRedeem={onRedeem} />
      )}
      {p.access && (
        <Link className="block text-sm font-semibold text-brand-600 underline" href="/learning">
          {t("offers.learn")}
        </Link>
      )}
      <div className="flex flex-wrap gap-2">
        {p.status === "pending" && p.checkoutUrl && (
          <a className="rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-white" href={p.checkoutUrl}>
            {t("offers.checkout")}
          </a>
        )}
        <Button variant="secondary" disabled={busy} onClick={() => onAction("refresh")}>
          {t("offers.refresh")}
        </Button>
        {p.subscriptionStatus && p.provider !== "mollie" && (
          <Button variant="secondary" disabled={busy} onClick={() => onAction("billing")}>
            {t("offers.billingPortal")}
          </Button>
        )}
        {recurring &&
          p.subscriptionStatus &&
          !["canceled", "incomplete_expired"].includes(p.subscriptionStatus) &&
          !p.cancelAtPeriodEnd && (
            <Button variant="secondary" disabled={busy} onClick={() => onAction("cancel")}>
              {t("offers.cancel")}
            </Button>
          )}
        {/* Withdrawing right at the purchase (ADR 0281), while the server says so. */}
        <WithdrawHere
          contract="organisation"
          reference={`${p.organisation.name} · ${p.id}`}
          until={p.withdrawableUntil}
        />
      </div>
      <Folds>
        <Fold title={t("offers.includes")} count={p.offer.courses.length}>
          {p.offer.summary && (
            <p className="text-sm whitespace-pre-wrap text-slate-600 dark:text-slate-300">{p.offer.summary}</p>
          )}
          <ul className="list-disc pl-5 text-sm">
            {p.offer.courses.map((c) => (
              <li key={c.id}>{c.title}</li>
            ))}
          </ul>
        </Fold>
        {p.payments.length > 0 && (
          <Fold title={t("offers.payments")} count={p.payments.length} testId="offer-payments">
            <ul className="space-y-1 text-sm">
              {p.payments.map((x) => (
                <li key={x.id}>
                  {dateTime(x.paidAt)} · {x.refunded ? t("offers.status.refunded") : t("offers.receipt")}
                  {x.documentUrl && (
                    <>
                      {" "}
                      ·{" "}
                      <a href={x.documentUrl} target="_blank" rel="noreferrer" className="underline">
                        {t("offers.openReceipt")}
                      </a>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </Fold>
        )}
      </Folds>
    </Card>
  );
}
