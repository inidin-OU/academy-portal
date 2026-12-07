import type { KlarnaPayer } from "@academy/contracts";
import { HttpError } from "../../errors.js";
import { marketplaceSettings, routeOf } from "../../payments/marketplace.js";
import type { Commerce } from "./context.js";
import { priced, type Checkout } from "./checkout.js";
import {
  adyenCheckout,
  mangopayCheckout,
  mollieCheckout,
  ownAdyenCheckout,
  ownVivaCheckout,
  stripeCheckout,
  vivaCheckout,
} from "./checkout-providers.js";
import { waiverOf, type Buyer, type Item, type Org } from "./items.js";
import { assertSellingOpen, marketplaceProvider, twoStepOf, type MarketplacePick } from "./selling.js";

/** Whether the marketplace provider takes the payer's address for Klarna, and has Klarna on. */
const klarnaThrough = (other: MarketplacePick, klarnaVia: Checkout["klarnaVia"]) =>
  !!(other && (other.provider === "mollie" || other.provider === "mangopay") && klarnaVia.includes(other.provider));

/** How the buyer asked to pay, and where they come back to. */
export interface CheckoutOptions {
  back?: string;
  voucher?: string;
  klarna?: KlarnaPayer;
  waiver?: boolean;
  waiverAcknowledged?: boolean;
}

/**
 * Opens an order and a payment for it (a course, a live session or a mentoring package); returns
 * where to send the buyer. The buyer's waiver (ADR 0254) is checked first and kept on the order.
 */
export async function startCheckout(
  c: Commerce,
  o: Org,
  item: Item | Omit<Item, "kind">,
  buyer: Buyer,
  { back, voucher: voucherCode, klarna, waiver, waiverAcknowledged }: CheckoutOptions = {},
) {
  const course: Item = { kind: "course", ...item };
  const w = waiverOf(course, waiver, course.kind === "course" && (await twoStepOf(c.sql, o.id)), waiverAcknowledged);
  if ((await routeOf(c.sql, o.id)).route === "marketplace") await assertSellingOpen(c.sql, o.id);
  const page = back ?? `${c.config.webUrl}/o/${encodeURIComponent(o.slug)}/courses/${course.id}`;
  // A voucher (ADR 0023) takes its discount off; one that takes all of it needs no payment at all.
  const p = await priced(c, o, course, buyer.id, voucherCode);
  // Paid with Mollie, Mangopay, Adyen or Viva where the platform sells (or pays) the organisation through it (ADR 0205).
  const other = await marketplaceProvider(c, o.id, course.currency);
  // The payer's address for Klarna goes only to a provider that needs it and has Klarna on.
  const klarnaVia = (await marketplaceSettings(c.sql)).payouts.klarna;
  // Outside the marketplace: the organisation's own Mollie account where it sells with it (ADR 0268).
  const ownMollie = other ? null : await c.mollie.ownPick(o.id);
  if (klarna && !klarnaThrough(other, klarnaVia) && !ownMollie?.klarna)
    throw new HttpError(409, "klarna_unavailable", "Klarna isn't offered for this purchase");
  return checkoutWith(c, { o, course, buyer, p, w, page, klarna, klarnaVia }, other, ownMollie);
}

type OwnMollie = Awaited<ReturnType<Commerce["mollie"]["ownPick"]>>;

/** The way of paying a sale goes to: an own account of the organisation, a marketplace provider, or Stripe. */
async function checkoutWith(c: Commerce, sale: Checkout, other: MarketplacePick, ownMollie: OwnMollie) {
  const { o } = sale;
  // Or its own Viva account (ADR 0271): a payment order there, no terms, no commission; Academy invoices it in its name.
  const ownViva = other || ownMollie ? null : await c.viva.ownPick(o.id);
  if (ownViva) return ownVivaCheckout(c, sale, ownViva);
  // Or its own Adyen account (ADR 0273): a payment link there without splits; Academy invoices it in its name.
  const ownAdyen = other || ownMollie ? null : await c.adyen.ownPick(o.id);
  if (ownAdyen) return ownAdyenCheckout(c, sale, ownAdyen);
  if (other?.provider === "viva") return vivaCheckout(c, sale, other.pick);
  if (other?.provider === "adyen") return adyenCheckout(c, sale, other.pick);
  if (other?.provider === "mangopay") return mangopayCheckout(c, sale, other.pick);
  const viaMollie = other?.provider === "mollie" ? other.pick : ownMollie;
  if (viaMollie) return mollieCheckout(c, sale, viaMollie);
  return stripeCheckout(c, sale);
}
