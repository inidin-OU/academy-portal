/**
 * Pins the money paths of the payment helpers as they are today: the platform voucher checks
 * (platform-vouchers.ts), the marketplace seller view (marketplace-sellers.ts), a payout through Mangopay with
 * its moves and wire (marketplace-mangopay.ts) and the payout statement PDF (marketplace-documents.ts). The
 * expected values in payments-pin-expected.json were taken from these cases on the code as it was.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mangopayCase, sellerCase, statementCase, voucherCase } from "./payments-pin-money-cases.js";

const expected = JSON.parse(readFileSync(new URL("./payments-pin-expected.json", import.meta.url), "utf8"));
/** Through JSON, as the expected values were stored. */
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));

describe("payment money paths (pins)", () => {
  it("platform vouchers: each refusal in its order, the discounts and the smallest charge", async () => {
    const got = plain(await voucherCase());
    expect(got.map((c: { result: { error?: { code: string } } }) => c.result.error?.code ?? "ok")).toEqual([
      "voucher_invalid",
      "voucher_invalid",
      "voucher_invalid",
      "voucher_invalid",
      "voucher_expired",
      "voucher_redeemed",
      "voucher_used_up",
      "voucher_not_for_this",
      "voucher_currency",
      "ok",
      "ok",
      "voucher_minimum",
      "ok",
      "ok",
    ]);
    expect(got).toEqual(expected.voucherCase);
  });

  it("the seller view: none saved, complete, with gaps, outside the marketplace, without it", async () => {
    expect(plain(await sellerCase())).toEqual(expected.sellerCase);
  });

  it("a Mangopay payout: the moves per order, the wire, and each refusal", async () => {
    const got = plain(await mangopayCase());
    expect(got.map((c: { result: unknown }) => c.result)).toEqual([
      { ok: { ref: "PO1", paidCents: 2000 } },
      { ok: { ref: "PO2", paidCents: 3000 } },
      { error: "Mangopay refused the bank wire: Bank refused" },
      { error: "Mangopay refused the bank wire: 002998" },
      { error: "no money of this organisation's sales left in the buyers' wallets to pay out" },
      { error: "the organisation's Mangopay account can't be paid out yet" },
      { error: "the organisation's Mangopay account can't be paid out yet" },
      { error: "the organisation's Mangopay account can't be paid out yet" },
    ]);
    expect(got).toEqual(expected.mangopayCase);
  });

  it("the payout statement PDF, byte for byte with the clock fixed", async () => {
    expect(await statementCase()).toEqual(expected.statementCase);
  });
});
