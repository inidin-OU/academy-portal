/**
 * Pins what the HTTP helpers of Adyen, Mollie and Stripe send and return today (payments/adyen.ts, mollie.ts,
 * stripe.ts): address, method, headers with the idempotency keys, body, and the errors they raise. The expected
 * values in payments-pin-expected.json were taken from these cases on the code as it was.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { adyenCase, mollieCase, stripeCase } from "./payments-pin-http-cases.js";

const expected = JSON.parse(readFileSync(new URL("./payments-pin-expected.json", import.meta.url), "utf8"));
/** Through JSON, as the expected values were stored. */
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));

describe("payment provider requests (pins)", () => {
  it("Adyen: payment link, legal entity, account holder, transfer and a refused payout", async () => {
    const got = plain(await adyenCase());
    expect(got.sent.map((r: { headers: Record<string, string> }) => r.headers["idempotency-key"] ?? null)).toEqual([
      "order-order-1",
      "le-tenant-1",
      null,
      "share-1",
      "payout-1",
    ]);
    expect(got).toEqual(expected.adyenCase);
  });

  it("Mollie: payment, read, customer, subscription found and changed, and a refusal", async () => {
    const got = plain(await mollieCase());
    expect(got.sent.map((r: { method: string; url: string }) => `${r.method} ${r.url}`)).toEqual([
      "POST https://mollie.test/v2/payments",
      "GET https://mollie.test/v2/payments/tr_1?testmode=true",
      "POST https://mollie.test/v2/customers",
      "GET https://mollie.test/v2/customers/cst_1/subscriptions?limit=250&testmode=true",
      "GET https://mollie.test/v2/customers/cst_1/subscriptions?limit=250",
      "PATCH https://mollie.test/v2/customers/cst_1/subscriptions/sub_b",
      "PATCH https://mollie.test/v2/customers/cst_1/subscriptions/sub_b",
      "GET https://mollie.test/v2/payments/tr_missing",
    ]);
    expect(got).toEqual(expected.mollieCase);
  });

  it("Stripe: checkout sessions for each way a session is made, and one Stripe refuses", async () => {
    expect(plain(await stripeCase())).toEqual(expected.stripeCase);
  });
});
