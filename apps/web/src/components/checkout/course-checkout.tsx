"use client";

import { useState } from "react";
import type { CourseAccessState, PublicCourseDetail } from "@academy/contracts";
import { usePrice } from "@/components/catalog";
import { CheckoutDialog, OrderButton } from "@/components/checkout-dialog";
import { useDialog } from "@/components/form-dialog";
import { OrganisationDataNotice } from "@/components/organisation-data-notice";
import { PayOnInvoice, type usePaymentOptions } from "@/components/pay-on-invoice";
import { PayWithKlarna } from "@/components/pay-with-klarna";
import { SecurePayment } from "@/components/checkout/secure-payment";
import { SellerNotice } from "@/components/seller-notice";
import { Button, ErrorText } from "@/components/ui";
import { VatNote } from "@/components/vat-note";
import { VoucherField } from "@/components/vouchers";
import { ContentWaiverBoxes, NO_CONTENT_WAIVER, contentWaiverGiven } from "@/components/withdrawal-waiver";
import { api, ApiRequestError } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useOperator } from "@/lib/portal";
import { usePrivacyNotice } from "@/lib/privacy-notices";
import { useErrorText } from "@/lib/use-error-text";

/**
 * Buying a course on its public page (P16): the "Book" button and the window with the whole
 * purchase (`CheckoutDialog` keeps its order). The voucher, the withdrawal boxes and the order live
 * here; paying by card leaves for the payment page, on invoice it gives access at once (`onAccess`).
 */
export function CourseCheckout({
  course,
  slug,
  token,
  payOptions,
  onAccess,
}: {
  course: PublicCourseDetail;
  slug: string;
  token: string;
  payOptions: ReturnType<typeof usePaymentOptions>;
  onAccess: (access: CourseAccessState) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const price = usePrice();
  const operator = useOperator();
  const notice = usePrivacyNotice();
  const booking = useDialog();
  const priceText = price(course.priceCents!, course.currency);
  // A voucher code from the organisation (ADR 0023); the total after it, for the code it was checked for.
  const [voucher, setVoucher] = useState("");
  const [checked, setChecked] = useState<{ code: string; total: string } | null>(null);
  // Access starts at once, so the right of withdrawal ends with it (ADR 0254): ticked before paying,
  // in two separate boxes where the platform sells or the organisation's seat asks for them (ADR 0285).
  const [waiver, setWaiver] = useState(NO_CONTENT_WAIVER);
  const twoStep = course.waiverConfirmations;
  const seller = course.seller === "platform" ? (operator.company ?? operator.product) : course.organisation.name;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const buy = async () => {
    setBusy(true);
    setError(null);
    try {
      const { checkoutUrl } = await api.checkout(
        token,
        course.id,
        voucher.trim() || undefined,
        waiver.waiver,
        twoStep ? waiver.acknowledged : undefined,
      );
      window.location.assign(checkoutUrl);
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiRequestError && err.code === "already_enrolled")
        onAccess(await api.courseAccess(token, course.id));
      else setError(errorText(err));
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
          title: course.title,
          total: priceText,
          withVoucher: checked?.code === voucher ? checked.total : null,
        }}
        dataNotice={notice?.external && <OrganisationDataNotice slug={slug} of={{ course: course.id }} />}
        voucher={
          <VoucherField
            value={voucher}
            onChange={setVoucher}
            items={[{ item: { kind: "course", id: course.id } }]}
            onChecked={(code, p) => setChecked(p ? { code, total: price(p.totalCents, p.currency) } : null)}
          />
        }
        vat={<VatNote vat={course.vat} className="text-xs text-slate-500" />}
        seller={
          <SellerNotice
            of="course"
            paid
            seller={course.seller}
            organisation={course.organisation.name}
            slug={slug}
            legal={course.legal}
          />
        }
        waiver={<ContentWaiverBoxes twoStep={twoStep} seller={seller} value={waiver} onChange={setWaiver} />}
        order={
          <OrderButton ready={contentWaiverGiven(twoStep, waiver)} busy={busy} onClick={() => void buy()}>
            {busy ? t("catalog.access.redirecting") : t("catalog.access.buy", { price: priceText })}
          </OrderButton>
        }
        more={
          <>
            <SecurePayment />
            <PayOnInvoice
              token={token}
              kind="course"
              id={course.id}
              options={payOptions}
              voucher={voucher}
              waiver={waiver.waiver}
              waiverAcknowledged={twoStep ? waiver.acknowledged : undefined}
              onAccess={() => void api.courseAccess(token, course.id).then(onAccess)}
            />
            <PayWithKlarna
              token={token}
              kind="course"
              id={course.id}
              options={payOptions}
              voucher={voucher}
              waiver={waiver.waiver}
              waiverAcknowledged={twoStep ? waiver.acknowledged : undefined}
            />
            <ErrorText error={error} />
          </>
        }
      />
    </>
  );
}
