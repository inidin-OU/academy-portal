import { withTenant } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { createCheckoutSession, type StripeConfig } from "../../payments/stripe.js";
import { commissionOf, marketplaceSettings, termsOf, type MarketplaceTerms } from "../../payments/marketplace.js";
import type { Commerce } from "./context.js";
import {
  bookFreeBack,
  cancelUrl,
  couponFor,
  coversAll,
  draftOf,
  failOrder,
  openOrder,
  providerError,
  successUrl,
  type Checkout,
} from "./checkout.js";
import { waiverAtPayButton } from "./confirmation.js";
import type { MolliePick } from "./mollie.js";
import {
  insertAdyenOrder,
  insertMangopayOrder,
  insertMollieOrder,
  insertOwnAdyenOrder,
  insertOwnVivaOrder,
  insertStripeOrder,
  insertVivaOrder,
} from "./repo.js";
import { agencyAccount, stripeOf, type MarketplacePick } from "./selling.js";

// One way of paying each: the order it places and the payment page it opens. A voucher that
// takes all of the price books the order without payment instead.

type PickOf<P extends NonNullable<MarketplacePick>["provider"]> = Extract<
  NonNullable<MarketplacePick>,
  { provider: P }
>["pick"];
type OwnPickOf<K extends "viva" | "adyen"> = NonNullable<Awaited<ReturnType<Commerce[K]["ownPick"]>>>;

/** The amount left to pay after the voucher. */
const amountOf = (s: Checkout) => s.course.priceCents - s.p.discount;

/** On the organisation's own Viva account (ADR 0271): no terms, no commission; Academy invoices it in its name. */
export async function ownVivaCheckout(c: Commerce, s: Checkout, pick: OwnPickOf<"viva">) {
  if (coversAll(s)) return bookFreeBack(c, s);
  if (s.course.currency.toUpperCase() !== "EUR")
    throw new HttpError(409, "viva_currency", "Viva takes payments in euros only");
  const amountCents = amountOf(s);
  const orderId = await openOrder(c, s, (tx) => insertOwnVivaOrder(tx, draftOf(s, amountCents)));
  return c.viva.ownCheckout(pick, {
    order: { id: orderId, amountCents, title: s.course.title },
    buyer: s.buyer,
    successUrl: successUrl(s.page, orderId),
    cancelUrl: cancelUrl(s.page),
  });
}

/** On the organisation's own Adyen account (ADR 0273): a payment link without splits; Academy invoices it in its name. */
export async function ownAdyenCheckout(c: Commerce, s: Checkout, pick: OwnPickOf<"adyen">) {
  if (coversAll(s)) return bookFreeBack(c, s);
  if (s.course.currency.toUpperCase() !== "EUR")
    throw new HttpError(409, "adyen_currency", "Adyen takes payments in euros only here");
  const amountCents = amountOf(s);
  const orderId = await openOrder(c, s, (tx) => insertOwnAdyenOrder(tx, draftOf(s, amountCents)));
  return c.adyen.ownCheckout(pick, {
    order: { id: orderId, amountCents, currency: s.course.currency, title: s.course.title },
    buyer: s.buyer,
    successUrl: successUrl(s.page, orderId),
  });
}

/** Through Viva in the marketplace, with the platform's commission. */
export async function vivaCheckout(c: Commerce, s: Checkout, pick: PickOf<"viva">) {
  if (coversAll(s)) return bookFreeBack(c, s);
  const amountCents = amountOf(s);
  const commission = c.viva.commissionFor(pick, amountCents);
  const orderId = await openOrder(c, s, (tx) => insertVivaOrder(tx, draftOf(s, amountCents), pick.terms, commission));
  return c.viva.checkout(pick, {
    tenantId: s.o.id,
    order: { id: orderId, amountCents, title: s.course.title },
    buyer: s.buyer,
    successUrl: successUrl(s.page, orderId),
    cancelUrl: cancelUrl(s.page),
    commissionCents: commission,
  });
}

/** Through Adyen in the marketplace, with the platform's commission. */
export async function adyenCheckout(c: Commerce, s: Checkout, pick: PickOf<"adyen">) {
  if (coversAll(s)) return bookFreeBack(c, s);
  const amountCents = amountOf(s);
  const commission = c.adyen.commissionFor(pick, amountCents);
  const orderId = await openOrder(c, s, (tx) => insertAdyenOrder(tx, draftOf(s, amountCents), pick.terms, commission));
  return c.adyen.checkout(pick, {
    tenantId: s.o.id,
    order: { id: orderId, amountCents, currency: s.course.currency, title: s.course.title },
    buyer: s.buyer,
    successUrl: successUrl(s.page, orderId),
    commissionCents: commission,
  });
}

/** Through Mangopay in the marketplace; the payer's address goes along for Klarna. */
export async function mangopayCheckout(c: Commerce, s: Checkout, pick: PickOf<"mangopay">) {
  if (coversAll(s)) return bookFreeBack(c, s);
  const amountCents = amountOf(s);
  const orderId = await openOrder(c, s, (tx) => insertMangopayOrder(tx, draftOf(s, amountCents), pick.terms));
  return c.mangopay.checkout(pick, {
    tenantId: s.o.id,
    order: { id: orderId, amountCents, currency: s.course.currency },
    buyer: s.buyer,
    successUrl: successUrl(s.page, orderId),
    ...(s.klarna ? { klarna: { payer: s.klarna, title: s.course.title } } : {}),
  });
}

/** Through Mollie, in the marketplace or on the organisation's own account (ADR 0268). */
export async function mollieCheckout(c: Commerce, s: Checkout, pick: MolliePick) {
  if (coversAll(s)) return bookFreeBack(c, s);
  const amountCents = amountOf(s);
  const fee = c.mollie.feeOf(pick, amountCents);
  // On its own account: no terms, no commission; Academy invoices it in its name (ADR 0259).
  const terms = pick.saleModel === "own" ? null : pick.terms;
  const account = pick.saleModel === "own" ? "organisation" : pick.saleModel === "agency" ? "connected" : "platform";
  const organization = pick.saleModel === "resale" ? null : pick.organizationId;
  const orderId = await openOrder(c, s, (tx) =>
    insertMollieOrder(tx, draftOf(s, amountCents), { account, terms, fee, organization }),
  );
  return c.mollie.checkout(pick, {
    tenantId: s.o.id,
    order: { id: orderId, amountCents, currency: s.course.currency, title: s.course.title },
    buyer: s.buyer,
    feeCents: fee,
    successUrl: successUrl(s.page, orderId),
    cancelUrl: cancelUrl(s.page),
    ...(s.klarna ? { klarna: s.klarna } : {}),
  });
}

/** A Stripe order on its way to Stripe Checkout. */
interface StripeSale {
  stripe: StripeConfig;
  orderId: string;
  amountCents: number;
  terms: MarketplaceTerms | null;
  agency: Awaited<ReturnType<typeof agencyAccount>>;
  couponId: string | undefined;
}

/** What Stripe Checkout is asked for: the price (or the coupon), the pages back, the connected account, Klarna, the waiver. */
async function stripeSessionInput(
  c: Commerce,
  s: Checkout,
  x: StripeSale,
): Promise<Parameters<typeof createCheckoutSession>[1]> {
  const { agency, terms } = x;
  return {
    amountCents: agency?.charge === "direct" ? x.amountCents : s.course.priceCents,
    currency: s.course.currency,
    productName: s.course.title,
    productDescription: s.course.summary || undefined,
    customerEmail: s.buyer.email,
    successUrl: successUrl(s.page, x.orderId),
    cancelUrl: cancelUrl(s.page),
    orderId: x.orderId,
    tenantId: s.o.id,
    locale: s.buyer.locale,
    ...(x.couponId ? { couponId: x.couponId } : {}),
    ...(agency && terms
      ? {
          connect: {
            account: agency.account,
            charge: agency.charge,
            applicationFeeCents: commissionOf(x.amountCents, terms),
          },
        }
      : {}),
    ...(terms && (await marketplaceSettings(c.sql)).payouts.invoicing === "academy" ? { academyInvoice: true } : {}),
    // On the marketplace Klarna shows on Stripe's page only when the host turned it on for Stripe.
    ...(terms && !s.klarnaVia.includes("stripe") ? { excludeKlarna: true } : {}),
    ...(s.w.kind ? { submitMessage: waiverAtPayButton(s.w.kind, s.buyer.locale) } : {}),
  };
}

/** Opens the Checkout Session of a placed order; a refused or failed request marks the order failed. */
async function openStripeSession(c: Commerce, s: Checkout, x: StripeSale) {
  try {
    const session = await createCheckoutSession(x.stripe, await stripeSessionInput(c, s, x));
    await withTenant(
      c.sql,
      { tenantId: s.o.id },
      (tx) => tx`update orders set checkout_session_id = ${session.id} where id = ${x.orderId}`,
    );
    return session.url;
  } catch (err) {
    await failOrder(c.sql, s.o.id, x.orderId);
    c.log.error({ err }, "stripe checkout failed");
    throw providerError(err);
  }
}

/** With Stripe: the organisation's own account, or the platform's as a marketplace (ADR 0200, 0205). */
export async function stripeCheckout(c: Commerce, s: Checkout) {
  const { o, p } = s;
  const stripe = await stripeOf(c, o.id);
  // A voucher for all of it with no online payment set up books without payment.
  if (coversAll(s) && !stripe) return bookFreeBack(c, s);
  if (!stripe) throw new HttpError(409, "payments_unavailable", "online payment is not set up for this organisation");
  // A marketplace order keeps the terms it is sold on (ADR 0205).
  const terms = stripe.source === "platform" ? await termsOf(c.sql, o.id) : null;
  // With the organisation as seller and its connected account taking payments, Stripe charges it
  // (direct) or the platform for it (destination), the commission kept as application fee.
  const agency =
    terms?.saleModel === "agency" && terms.providers.includes("stripe") ? await agencyAccount(c.sql, o.id) : null;
  // A voucher for all of it otherwise goes through Stripe too: it takes no payment and issues an
  // invoice of 0, so a purchase can be tried out at no cost (ADR 0223). A connected account's
  // charge carries a commission, so there it books without payment.
  if (coversAll(s) && agency) return bookFreeBack(c, s);
  const amountCents = amountOf(s);
  // A coupon lives in one account: a direct charge takes the discounted price instead.
  const couponId = p.offer && agency?.charge !== "direct" ? await couponFor(c, o, stripe, p.offer) : undefined;
  const account = agency?.charge === "direct" ? "connected" : stripe.source;
  const orderId = await openOrder(c, s, (tx) =>
    insertStripeOrder(tx, draftOf(s, amountCents), { account, terms, connectedAccount: agency?.account ?? null }),
  );
  return openStripeSession(c, s, { stripe, orderId, amountCents, terms, agency, couponId });
}
