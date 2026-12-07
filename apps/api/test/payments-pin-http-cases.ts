/**
 * The HTTP cases of the payment pins (payments-pin-http.test.ts), each a plain function that returns what it saw:
 * what the helpers of Adyen, Mollie and Stripe send and return, against the fetch double of payments-pin-kit.ts.
 */
import {
  bankPayout,
  createLegalEntity,
  createPaymentLink,
  getAccountHolder,
  internalTransfer,
  type AdyenConfig,
} from "../src/payments/adyen.js";
import {
  createCustomer,
  createPayment,
  findSubscription,
  getPayment,
  updateSubscriptionAmount,
} from "../src/payments/mollie.js";
import { createCheckoutSession, type CheckoutInput, type StripeConfig } from "../src/payments/stripe.js";
import { outcome, withDoubles } from "./payments-pin-kit.js";

const ADYEN: AdyenConfig = {
  live: false,
  merchantAccount: "AcademyMA",
  balancePlatform: "AcademyBP",
  liableBalanceAccount: "BA_LIABLE",
  checkoutKey: "ck-1",
  platformKey: "pk-1",
  lemKey: "lk-1",
  hmacKey: null,
  platformHmacKey: null,
  urls: {
    checkout: "https://adyen.test/checkout/v71",
    bcl: "https://adyen.test/bcl/v2",
    btl: "https://adyen.test/btl/v4",
    lem: "https://adyen.test/lem/v3",
  },
};

/** Adyen: a payment link, a legal entity, an account holder read, a transfer, and a payout Adyen refuses. */
export async function adyenCase() {
  return withDoubles(
    (r) =>
      r.url.endsWith("/paymentLinks")
        ? { status: 201, json: { id: "PL1", url: "https://pay.adyen.test/PL1" } }
        : r.url.endsWith("/legalEntities")
          ? { status: 200, json: { id: "LE1" } }
          : r.url.includes("/accountHolders/")
            ? { status: 200, json: { id: "AH1", status: "active" } }
            : JSON.parse(r.body ?? "{}").category === "bank"
              ? {
                  status: 422,
                  json: {
                    detail: "Invalid transfer",
                    errorCode: "30_002",
                    invalidFields: [{ name: "amount", message: "too high" }],
                  },
                }
              : { status: 200, json: { id: "TR1", status: "authorised" } },
    async () => [
      await outcome(
        createPaymentLink(ADYEN, {
          orderId: "order-1",
          tenantId: "tenant-1",
          amountCents: 4900,
          currency: "eur",
          description: "Course",
          returnUrl: "https://web/back",
          email: "a@example.com",
          locale: "de",
        }),
      ),
      await outcome(
        createLegalEntity(ADYEN, {
          legalName: "Seller OÜ",
          country: "EE",
          street: "Road 1",
          postalCode: "10111",
          city: "Example City",
          registrationNumber: null,
          vatNumber: "EE1",
          reference: "tenant-1",
        }),
      ),
      await outcome(getAccountHolder(ADYEN, "AH 1")),
      await outcome(
        internalTransfer(ADYEN, {
          to: "BA_ORG",
          amountCents: 1200,
          currency: "eur",
          reference: "share-1",
          description: "Share",
        }),
      ),
      await outcome(
        bankPayout(ADYEN, {
          from: "BA_ORG",
          transferInstrumentId: "SE1",
          amountCents: 1200,
          currency: "eur",
          reference: "payout-1",
          description: "Payout MP-2026-1",
        }),
      ),
    ],
  );
}

const MOLLIE = { apiUrl: "https://mollie.test" };
const sub = { customerId: "cst_1", subscriptionId: "sub_b" };

/** Mollie: a payment, reading it, a customer, finding and changing a subscription, and a refusal. */
export async function mollieCase() {
  return withDoubles(
    (r) =>
      r.url.includes("/payments/tr_missing")
        ? { status: 404, json: { title: "Not Found", detail: "No payment exists with token tr_missing." } }
        : r.method === "POST" && r.url.endsWith("/v2/payments")
          ? { status: 201, json: { id: "tr_1", _links: { checkout: { href: "https://mollie.test/pay/tr_1" } } } }
          : r.url.endsWith("/v2/customers")
            ? { status: 201, json: { id: "cst_1" } }
            : r.url.includes("/subscriptions?")
              ? {
                  status: 200,
                  json: {
                    _embedded: {
                      subscriptions: [
                        { id: "sub_a", metadata: { academy_offer_purchase: "p-0" } },
                        { id: "sub_b", metadata: { academy_offer_purchase: "p-1" } },
                      ],
                    },
                  },
                }
              : { status: 200, json: { id: "tr_1", status: "paid" } },
    async () => [
      await outcome(
        createPayment(MOLLIE, "tok", {
          amountCents: 4900,
          currency: "eur",
          description: "Course",
          redirectUrl: "https://web/ok",
          cancelUrl: "https://web/cancel",
          webhookUrl: "https://api/hook",
          orderId: "order-1",
          tenantId: "tenant-1",
          locale: "fr",
          profileId: "pfl_1",
          testmode: true,
          applicationFeeCents: 300,
        }),
      ),
      await outcome(getPayment(MOLLIE, "tok", "tr_1", true)),
      await outcome(
        createCustomer(
          MOLLIE,
          "tok",
          { name: "Mia Buyer", email: "m@example.com", locale: "de", metadata: { p: "1" }, testmode: false },
          "customer-p-1",
        ),
      ),
      await outcome(findSubscription(MOLLIE, "tok", "cst_1", { key: "academy_offer_purchase", value: "p-1" }, true)),
      await outcome(findSubscription(MOLLIE, "tok", "cst_1", { key: "academy_offer_purchase", value: "p-9" })),
      await outcome(updateSubscriptionAmount(MOLLIE, "tok", sub, { cents: 1990, currency: "eur" }, true)),
      await outcome(updateSubscriptionAmount(MOLLIE, "tok", sub, { cents: 2990, currency: "eur" })),
      await outcome(getPayment(MOLLIE, "tok", "tr_missing")),
    ],
  );
}

const STRIPE: StripeConfig = {
  secretKey: "sk_test_1",
  webhookSecret: "whsec_1",
  apiUrl: "https://stripe.test",
  automaticTax: true,
  invoices: true,
  invoiceFooter: "No VAT: small business",
};
const SESSION: CheckoutInput = {
  amountCents: 4900,
  currency: "eur",
  productName: "Course",
  customerEmail: "b@example.com",
  successUrl: "https://web/ok",
  cancelUrl: "https://web/cancel",
  orderId: "order-1",
  tenantId: "tenant-1",
};

/** Stripe: checkout sessions over the ways a session is made, and one Stripe refuses. */
export async function stripeCase() {
  return withDoubles(
    (r) =>
      r.body?.includes("client_reference_id=order-bad")
        ? { status: 400, json: { error: { message: "No such coupon" } } }
        : { status: 200, json: { id: "cs_1", url: "https://checkout.stripe.test/cs_1" } },
    async () => [
      await outcome(createCheckoutSession(STRIPE, SESSION)),
      await outcome(
        createCheckoutSession({ ...STRIPE, invoiceFooter: null, automaticTax: false }, { ...SESSION, locale: "de" }),
      ),
      await outcome(
        createCheckoutSession(STRIPE, {
          ...SESSION,
          productDescription: "A long course",
          locale: "en",
          couponId: "co_1",
          connect: { account: "acct_1", charge: "destination", applicationFeeCents: 490 },
          excludeKlarna: true,
          submitMessage: "I waive my right of withdrawal",
        }),
      ),
      await outcome(
        createCheckoutSession(
          { ...STRIPE, invoiceFooter: null },
          { ...SESSION, connect: { account: "acct_2", charge: "destination", applicationFeeCents: 100 } },
        ),
      ),
      await outcome(
        createCheckoutSession(STRIPE, {
          ...SESSION,
          connect: { account: "acct_3", charge: "direct", applicationFeeCents: 490 },
          academyInvoice: true,
        }),
      ),
      await outcome(createCheckoutSession(STRIPE, { ...SESSION, academyInvoice: true })),
      await outcome(createCheckoutSession(STRIPE, { ...SESSION, orderId: "order-bad" })),
    ],
  );
}
