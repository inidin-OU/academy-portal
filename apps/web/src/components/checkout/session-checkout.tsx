"use client";

import { useState } from "react";
import { withdrawalWaiverFor, type PublicLiveEventDetail } from "@academy/contracts";
import { usePrice } from "@/components/catalog";
import { CheckoutDialog, OrderButton } from "@/components/checkout-dialog";
import { useDialog } from "@/components/form-dialog";
import { OrganisationDataNotice } from "@/components/organisation-data-notice";
import { PayOnInvoice, type usePaymentOptions } from "@/components/pay-on-invoice";
import { PayWithKlarna } from "@/components/pay-with-klarna";
import { SellerNotice } from "@/components/seller-notice";
import { Button, ErrorText } from "@/components/ui";
import { VatNote } from "@/components/vat-note";
import { VoucherField } from "@/components/vouchers";
import { WithdrawalWaiverBox } from "@/components/withdrawal-waiver";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { usePrivacyNotice } from "@/lib/privacy-notices";
import { useErrorText } from "@/lib/use-error-text";

/**
 * Booking a paid live session on its public page (P16): the "Book" button and the window with the
 * whole purchase (`CheckoutDialog` keeps its order). Paying by card leaves for the payment page; on
 * invoice the person is registered at once (`onRegistered`).
 */
export function SessionCheckout({
  event,
  slug,
  token,
  invite,
  payOptions,
  onRegistered,
}: {
  event: PublicLiveEventDetail;
  slug: string;
  token: string;
  invite: string | null;
  payOptions: ReturnType<typeof usePaymentOptions>;
  onRegistered: () => void;
}) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const price = usePrice();
  const notice = usePrivacyNotice();
  const booking = useDialog();
  const priceText = price(event.priceCents!, event.currency);
  // A voucher code from the organisation (ADR 0023); the total after it, for the code it was checked for.
  const [voucher, setVoucher] = useState("");
  const [checked, setChecked] = useState<{ code: string; total: string } | null>(null);
  // A session within the 14 days starts within the withdrawal period: asked for before paying (ADR 0254).
  const need = withdrawalWaiverFor("live", event.scheduledStart);
  const [waiver, setWaiver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const book = async () => {
    setBusy(true);
    setError(null);
    try {
      const { checkoutUrl } = await api.liveCheckout(
        token,
        event.id,
        invite,
        voucher.trim() || undefined,
        need ? waiver : undefined,
      );
      window.location.assign(checkoutUrl);
    } catch (err) {
      setBusy(false);
      setError(errorText(err));
    }
  };

  return (
    <>
      <Button className="w-full py-2.5 text-base" onClick={() => booking.show()}>
        {t("catalog.checkout.open")}
      </Button>
      <CheckoutDialog
        {...booking.props}
        summary={{
          title: event.title,
          when: dateTime(event.scheduledStart),
          total: priceText,
          withVoucher: checked?.code === voucher ? checked.total : null,
        }}
        dataNotice={
          notice?.external && (
            <OrganisationDataNotice slug={slug} of={{ event: event.id, ...(invite ? { invite } : {}) }} />
          )
        }
        voucher={
          <VoucherField
            value={voucher}
            onChange={setVoucher}
            items={[{ item: { kind: "live", id: event.id } }]}
            onChecked={(code, p) => setChecked(p ? { code, total: price(p.totalCents, p.currency) } : null)}
          />
        }
        vat={<VatNote vat={event.vat} className="text-xs text-slate-500" />}
        seller={
          <SellerNotice
            of="session"
            paid
            seller={event.seller}
            organisation={event.organisation.name}
            slug={slug}
            legal={event.legal}
            online={event.kind === "online"}
          />
        }
        waiver={need && <WithdrawalWaiverBox kind={need} checked={waiver} onChange={setWaiver} />}
        order={
          <OrderButton ready={!need || waiver} busy={busy} onClick={() => void book()}>
            {t("catalog.events.book", { price: priceText })}
          </OrderButton>
        }
        more={
          <>
            <PayOnInvoice
              token={token}
              kind="live"
              id={event.id}
              options={payOptions}
              voucher={voucher}
              invite={invite}
              waiver={need ? waiver : undefined}
              onAccess={onRegistered}
            />
            <PayWithKlarna
              token={token}
              kind="live"
              id={event.id}
              options={payOptions}
              voucher={voucher}
              invite={invite}
              waiver={need ? waiver : undefined}
            />
            <ErrorText error={error} />
          </>
        }
      />
    </>
  );
}
