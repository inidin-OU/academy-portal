"use client";

import type { ReactNode } from "react";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

/**
 * Buying on a course's or live session's public page (P16, report G of the page rework): the page
 * keeps the price and a button that opens this window; the whole purchase is in here, in an order
 * the law asks for and the owner decided on 02.12.2026 — what is bought and its total first (Art. 8(2)
 * Consumer Rights Directive: directly before the order button), then what the organisation receives,
 * the voucher, the VAT, who sells and whose texts apply, the withdrawal boxes, and only then the
 * order buttons (paying by card, on invoice, with Klarna). The pages fill the parts; their order
 * is kept here so it can't drift apart between them.
 */
export function CheckoutDialog({
  open,
  onClose,
  summary,
  dataNotice,
  voucher,
  vat,
  seller,
  waiver,
  order,
  more,
}: {
  open: boolean;
  onClose: () => void;
  /** What is bought: its title, for a session its date, and the total price (after a checked voucher). */
  summary: { title: string; when?: string; total: string; withVoucher?: string | null };
  /** What the organisation receives, for a learner from outside (ADR 0312). */
  dataNotice?: ReactNode;
  voucher?: ReactNode;
  vat: ReactNode;
  /** Who sells, that it is a business, the contract and the legal texts (ADR 0250). */
  seller: ReactNode;
  /** The withdrawal boxes (ADR 0254/0285); none is ticked before the buyer ticks it. */
  waiver?: ReactNode;
  /** The main order button (`OrderButton`). */
  order: ReactNode;
  /** After it: secure payment, the other order buttons, errors. */
  more?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      size="lg"
      title={t("catalog.checkout.title")}
      testId="checkout-dialog"
      focusFirstField={false}
    >
      <section
        aria-label={t("catalog.checkout.summary")}
        className="space-y-1 rounded-lg bg-slate-50 p-3 dark:bg-slate-800"
        data-part="summary"
      >
        <p className="font-semibold">{summary.title}</p>
        {summary.when && <p className="text-sm text-slate-600 dark:text-slate-300">{summary.when}</p>}
        <p className="text-sm">
          {summary.withVoucher
            ? t("catalog.checkout.totalWithVoucher", { price: summary.withVoucher })
            : t("catalog.checkout.total", { price: summary.total })}
        </p>
      </section>
      {dataNotice && <div data-part="data">{dataNotice}</div>}
      {voucher && <div data-part="voucher">{voucher}</div>}
      <div data-part="vat">{vat}</div>
      <div data-part="seller">{seller}</div>
      {waiver && <div data-part="waiver">{waiver}</div>}
      <div data-part="order">{order}</div>
      {more && (
        <div className="space-y-3" data-part="more">
          {more}
        </div>
      )}
    </FormDialog>
  );
}

/**
 * The order button: locked while a required withdrawal box is unticked (`ready` false) or the order
 * is on its way. Its words must say on their own that ordering means paying (Art. 8(2) CRD).
 */
export function OrderButton({
  ready,
  busy,
  onClick,
  children,
}: {
  ready: boolean;
  busy: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button className="w-full py-2.5 text-base" disabled={busy || !ready} onClick={onClick}>
      {children}
    </Button>
  );
}
