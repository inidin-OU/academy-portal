/** Reads the purchase's first payment and closes an unpaid checkout when the buyer cancels or is erased. */
import { cancelPayment, getPayment, MollieError } from "../../../payments/mollie.js";
import type { PurchaseRow } from "./rows.js";
import type { MollieCall } from "./mollie-subscription.js";
import type { MollieObject } from "./mollie-shared.js";

/** Only the first payment recorded for this organisation and purchase may be read or cancelled. */
function boundPayment(p: PurchaseRow, payment: MollieObject) {
  if (
    payment.id !== p.checkoutId ||
    payment.metadata?.academy_offer_purchase !== p.id ||
    payment.metadata?.academy_tenant !== p.tenantId
  )
    throw new MollieError(502, "payment purchase binding mismatch");
  return payment;
}

/** Mollie can settle an open payment between GET and DELETE. Read it again if cancellation lost that race. */
export async function readFirstPayment(p: PurchaseRow, { cfg, token, testmode }: MollieCall, closing: boolean) {
  const id = p.checkoutId!;
  const read = async () => boundPayment(p, await getPayment(cfg, token, id, testmode));
  let payment = await read();
  const settled = (value: MollieObject) => ["paid", "canceled", "failed", "expired"].includes(value.status);
  if (!closing || settled(payment)) return payment;
  try {
    payment = boundPayment(p, await cancelPayment(cfg, token, id, testmode));
  } catch (err) {
    if (!(err instanceof MollieError && err.status === 422)) throw err;
    payment = await read();
  }
  if (!settled(payment)) throw new MollieError(502, "first payment is still open at Mollie");
  return payment;
}
