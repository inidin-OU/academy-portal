/**
 * The money cases of the payment pins (payments-pin-money.test.ts), each a plain function that returns what it saw:
 * the voucher checks, the seller view, a Mangopay payout and a payout statement, against the doubles of
 * payments-pin-kit.ts.
 */
import { createHash } from "node:crypto";
import { statementPdf } from "../src/payments/marketplace-documents.js";
import { payMangopay } from "../src/payments/marketplace-mangopay.js";
import { sellerView } from "../src/payments/marketplace-sellers.js";
import { forgetTokens, type MangopayConfig } from "../src/payments/mangopay.js";
import { platformVoucherFor, type VoucherPurchase } from "../src/payments/platform-vouchers.js";
import { NOW, outcome, sqlDouble, withDoubles, type Answer } from "./payments-pin-kit.js";

/** A platform voucher row as the query returns it, with its redemption counts. */
const voucher = (over: Record<string, unknown> = {}) => ({
  id: "v-1",
  code: "SPRING",
  percentOff: 20,
  amountOffCents: null,
  currency: null,
  appliesTo: "all",
  accountId: null,
  tenantId: null,
  duration: "once",
  durationMonths: null,
  validUntil: null,
  maxRedemptions: null,
  note: "",
  stripeCouponId: null,
  stripeKeyHint: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  revokedAt: null,
  points: null,
  pointsDays: null,
  redeemed: 0,
  mine: 0,
  ...over,
});
const LEARNER: VoucherPurchase = {
  kind: "premium",
  amountCents: 1000,
  currency: "eur",
  customer: { accountId: "acc-1", tenantId: null },
};

/** The voucher checks: each refusal in its order, the discounts, the smallest charge, and the queries. */
export async function voucherCase() {
  const cases: [Record<string, unknown> | null, VoucherPurchase][] = [
    [null, LEARNER],
    [{ revokedAt: new Date("2026-02-01T00:00:00Z") }, LEARNER],
    [{ accountId: "acc-2" }, LEARNER],
    [{ tenantId: "t-2" }, { ...LEARNER, customer: { accountId: null, tenantId: "t-1" } }],
    [{ validUntil: new Date("2026-05-31T00:00:00Z") }, LEARNER],
    [{ validUntil: new Date("2026-06-02T00:00:00Z"), mine: 1 }, LEARNER],
    [{ maxRedemptions: 3, redeemed: 3 }, LEARNER],
    [{ maxRedemptions: 3, redeemed: 2, appliesTo: "organisation_plan" }, LEARNER],
    [{ percentOff: null, amountOffCents: 500, currency: "usd" }, LEARNER],
    [{ percentOff: 33 }, LEARNER],
    [{ percentOff: null, amountOffCents: 5000, currency: "eur" }, LEARNER],
    [
      { percentOff: null, amountOffCents: 970, currency: "eur" },
      { ...LEARNER, kind: "course_request" },
    ],
    [
      { percentOff: 100, appliesTo: "course_request" },
      { ...LEARNER, kind: "course_request" },
    ],
    [
      { accountId: "acc-1", tenantId: "t-1" },
      { ...LEARNER, customer: { accountId: "acc-1", tenantId: "t-1" } },
    ],
  ];
  const out = [];
  for (const [row, p] of cases) {
    const db = sqlDouble(() => (row ? [voucher(row)] : []));
    const realNow = Date.now;
    Date.now = () => NOW;
    try {
      const r = await outcome(platformVoucherFor(db.sql, " spring ", p));
      out.push({
        result: "ok" in r ? { voucherId: r.ok.voucher.id, discountCents: r.ok.discountCents } : r,
        queries: db.ran,
      });
    } finally {
      Date.now = realNow;
    }
  }
  return out;
}

/** The platform's marketplace settings row, as far as the seller view reads it. */
const marketplaceRow = (over: Record<string, unknown>) => ({
  enabled: true,
  allowOwn: true,
  allowMarketplace: true,
  saleModel: "resale",
  providers: ["manual"],
  statements: "self_billing",
  sellerRequired: ["legal_name", "address", "country", "iban"],
  ...over,
});
const SELLER = {
  tenantId: "t-1",
  legalName: "Seller OÜ",
  addressLine1: "Road 1",
  addressLine2: null,
  postalCode: "10111",
  city: "Example City",
  country: "EE",
  taxNumber: "sealed",
  taxNumberHint: "…1234",
  vatNumber: "EE100",
  registrationNumber: "1234567",
  iban: "sealed",
  ibanHint: "…9876",
  vatNote: "VAT charged",
  chargesVat: false,
  selfBillingAgreedAt: new Date("2026-03-01T10:00:00Z"),
  selfBillingAgreedBy: "u-1",
  updatedAt: new Date("2026-03-02T10:00:00Z"),
};

/** The seller view: none saved, a complete seller with self-billing agreed, one with gaps, and outside the marketplace. */
export async function sellerCase() {
  const cases: [Record<string, unknown> | null, Record<string, unknown>, Record<string, unknown> | null][] = [
    [null, {}, null],
    [SELLER, {}, null],
    [
      { ...SELLER, iban: null, city: null, selfBillingAgreedAt: null, selfBillingAgreedBy: null, chargesVat: true },
      {},
      null,
    ],
    [
      { ...SELLER, legalName: null },
      { statements: "organisation_invoices" },
      { allowOwn: null, allowMarketplace: false, route: null },
    ],
    [{ ...SELLER, addressLine2: "Floor 2", selfBillingAgreedBy: "u-gone" }, { enabled: false }, null],
  ];
  const out = [];
  for (const [seller, settings, payments] of cases) {
    const tx = sqlDouble((text, values) =>
      text.includes("from marketplace_sellers")
        ? seller
          ? [seller]
          : []
        : text.includes("from users") && values[0] === "u-1"
          ? [{ name: "Ann Admin" }]
          : [],
    );
    const sql = sqlDouble((text) =>
      text.includes("from platform_marketplace")
        ? [marketplaceRow(settings)]
        : text.includes("from organisation_payments") && payments
          ? [payments]
          : text.includes("from platform_operator")
            ? [{ operationMode: "saas" }] // Explicit synthetic marketplace operator; installations start in single mode.
            : [],
    );
    out.push({ view: await outcome(sellerView(tx.sql, sql.sql, "t-1")), queries: tx.ran });
  }
  return out;
}

const MANGOPAY: MangopayConfig = { clientId: "academy", apiKey: "key", sandbox: true, apiUrl: "https://mangopay.test" };
const ORG = {
  userId: "U1",
  walletId: "W-ORG",
  recipientId: "R1",
  status: { userStatus: "ACTIVE", kycLevel: "REGULAR", recipient: "ACTIVE" },
};
const PAYOUT = {
  payoutId: "po-1",
  tenantId: "t-1",
  amountCents: 3000,
  currency: "EUR",
  statementNumber: "MP-2026-000042",
};

/** One payout run through Mangopay as the database and Mangopay answer it. */
async function payout(o: {
  org?: Record<string, unknown> | null;
  carried?: number;
  orders?: Record<string, unknown>[];
  transfers?: Answer[];
  wire?: Answer;
  amountCents?: number;
}) {
  forgetTokens();
  const db = sqlDouble((text) =>
    text.includes("from organisation_payments")
      ? o.org === null
        ? []
        : [o.org ?? ORG]
      : text.includes("::int as cents")
        ? [{ cents: o.carried ?? 0 }]
        : text.includes("as share_left")
          ? (o.orders ?? [])
          : [],
  );
  const transfers = [...(o.transfers ?? [])];
  const run = await withDoubles(
    (r) =>
      r.url.endsWith("/oauth/token")
        ? { status: 200, json: { access_token: "tok", expires_in: 3600 } }
        : r.url.endsWith("/transfers")
          ? (transfers.shift() ?? { status: 500, json: { Message: "no answer scripted" } })
          : (o.wire ?? { status: 200, json: { Id: "PO1", Status: "CREATED" } }),
    () =>
      payMangopay(db.sql, MANGOPAY, { ...PAYOUT, amountCents: o.amountCents ?? PAYOUT.amountCents }).then(
        (v) => ({ ok: v }),
        (err: Error) => ({ error: err.message }),
      ),
  );
  return {
    result: run.result,
    queries: db.ran,
    requests: run.sent.map((r) => ({ method: r.method, url: r.url, body: r.body })),
  };
}

const order = (id: string, shareLeft: number, walletLeft: number) => ({
  orderId: id,
  payerId: `P-${id}`,
  walletId: `W-${id}`,
  shareLeft,
  walletLeft,
});
const moved = (id: string, status: string) => ({ status: 200, json: { Id: id, Status: status } });

/** Mangopay payouts: the moves per order (moved, refused, failing to reach Mangopay, nothing left), then the wire. */
export async function mangopayCase() {
  return [
    await payout({
      carried: 200,
      orders: [
        order("o1", 900, 1000),
        order("o2", 0, 500),
        order("o3", 800, 600),
        order("o4", 700, 1000),
        order("o5", 500, 500),
        order("o6", 900, 900),
      ],
      transfers: [
        moved("T1", "SUCCEEDED"),
        moved("T3", "FAILED"),
        { status: 400, json: { Message: "One or several required parameters are missing or incorrect" } },
        moved("T5", "CREATED"),
        moved("T6", "SUCCEEDED"),
      ],
      wire: { status: 200, json: { Id: "PO1", Status: "CREATED" } },
    }),
    await payout({ carried: 3500, orders: [order("o1", 900, 1000)], wire: moved("PO2", "SUCCEEDED") }),
    await payout({
      orders: [order("o1", 900, 1000)],
      transfers: [moved("T1", "SUCCEEDED")],
      wire: { status: 200, json: { Id: "PO3", Status: "FAILED", ResultCode: "002999", ResultMessage: "Bank refused" } },
    }),
    await payout({
      orders: [order("o1", 900, 1000)],
      transfers: [moved("T1", "SUCCEEDED")],
      wire: { status: 200, json: { Id: "PO4", Status: "FAILED", ResultCode: "002998" } },
    }),
    await payout({ orders: [order("o1", 0, 0)] }),
    await payout({ org: { ...ORG, recipientId: null } }),
    await payout({ org: null }),
    await payout({ org: { ...ORG, status: { ...ORG.status, recipient: "PENDING" } } }),
  ];
}

const LINES = Array.from({ length: 70 }, (_, i) => ({
  date: new Date(Date.UTC(2026, 4, 1 + (i % 28), 22, 30)),
  kind: ["sale", "refund", "dispute", "dispute_won", "adjustment", "unknown_kind"][i % 6]!,
  item: i % 4 === 0 ? null : `Course ${i} with a rather long title that goes on and on`,
  grossCents: 1000 + i,
  taxCents: 160 + i,
  commissionCents: -(100 + i),
  shareCents: 740 + i,
}));

/** A payout statement made with the clock fixed: its SHA-256 and size, for a full seller, an empty one, and in German. */
export async function statementCase() {
  const RealDate = Date;
  class FixedDate extends RealDate {
    constructor(...a: unknown[]) {
      if (a.length) super(...(a as [number]));
      else super(NOW);
    }
    static override now() {
      return NOW;
    }
  }
  const base = {
    locale: null,
    selfBilling: false,
    number: "MP-2026-000042",
    runNumber: 7,
    issuedAt: new RealDate("2026-05-31T22:30:00Z"),
    timeZone: "Europe/Helsinki",
    platform: "Platform Ltd",
    seller: {
      legalName: "Seller OÜ",
      addressLine1: "Road 1",
      addressLine2: "Floor 2",
      postalCode: "10111",
      city: "Example City",
      country: "EE",
      vatNumber: "EE100",
      vatNote: "Not VAT registered: the small business rule applies to all of this seller's sales in Estonia.".repeat(
        2,
      ),
      ibanHint: "…9876",
    },
    organisation: "Seller",
    currency: "eur",
    lines: LINES.slice(0, 5),
    paidCents: 3700,
  };
  const inputs = [
    base,
    { ...base, locale: "de" as const, selfBilling: true, lines: LINES },
    { ...base, seller: null, lines: [], paidCents: 0 },
    {
      ...base,
      seller: { ...base.seller, legalName: null, postalCode: null, vatNote: null, ibanHint: null },
      selfBilling: true,
    },
  ];
  globalThis.Date = FixedDate as DateConstructor;
  try {
    const out = [];
    for (const input of inputs) {
      const pdf = await statementPdf(input);
      out.push({ sha256: createHash("sha256").update(pdf).digest("hex"), bytes: pdf.length });
    }
    return out;
  } finally {
    globalThis.Date = RealDate;
  }
}
