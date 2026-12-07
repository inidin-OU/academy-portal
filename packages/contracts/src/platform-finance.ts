import { z } from "zod";

/** Platform → Finanzen (ADR 0152): the platform's own payments, from its Stripe webhook. */

export const platformPaymentKinds = [
  "premium",
  "organisation_plan",
  "organisation_addon",
  "course_order",
  "course_feature",
  "organisation_sale",
  "other",
] as const;
export type PlatformPaymentKind = (typeof platformPaymentKinds)[number];
export const platformPaymentStatuses = ["paid", "failed", "refunded", "void"] as const;
export type PlatformPaymentStatus = (typeof platformPaymentStatuses)[number];

const vivaSecret = z.string().trim().min(8).max(500);
const vivaId = z.string().trim().min(3).max(200);
/**
 * How marketplace money reaches organisations (ADR 0205). `agency`: the organisation sells, the
 * platform arranges the sale for a commission. `resale`: the platform sells in its own name and
 * pays the organisation its share.
 */
export const saleModels = ["agency", "resale"] as const;
export const SaleModel = z.enum(saleModels);
export type SaleModel = z.infer<typeof SaleModel>;
/** The payment providers a host can turn on for its marketplace, and the manual way (statements and a payout file). */
export const marketplaceProviders = ["stripe", "mollie", "mangopay", "adyen", "viva", "manual"] as const;
export const MarketplaceProvider = z.enum(marketplaceProviders);
export type MarketplaceProvider = z.infer<typeof MarketplaceProvider>;
/** The providers that carry Klarna as a payment method (ADR 0205). */
export const klarnaProviders = ["stripe", "mollie", "mangopay", "adyen", "viva"] as const;
export const KlarnaProvider = z.enum(klarnaProviders);
export type KlarnaProvider = z.infer<typeof KlarnaProvider>;

/** The marketplace's payout settings (ADR 0205), each with its notice in the portal. */
export const MarketplacePayouts = z.object({
  providers: z
    .array(MarketplaceProvider)
    .max(marketplaceProviders.length)
    .transform((v) => [...new Set(v)]),
  stripe: z.object({
    /** The organisation's Stripe dashboard. */
    dashboard: z.enum(["express", "full", "none"]),
    /** Who bears connected accounts' losses: Stripe ("managed risk") or the platform. */
    losses: z.enum(["stripe", "platform"]),
    /** With agency: a direct charge on the organisation's account or a destination charge through the platform. */
    agencyCharge: z.enum(["direct", "destination"]),
  }),
  commission: z.object({
    /** Share of the net price, in basis points (100 = 1 %). */
    bps: z.number().int().min(0).max(10000),
    fixedCents: z.number().int().min(0).max(1_000_000),
    /** Who bears the provider's fees. */
    providerFeesBy: z.enum(["platform", "organisation"]),
  }),
  /** A share becomes available this many days after payment (for a live session not before its date). */
  holdDays: z.number().int().min(0).max(365),
  interval: z.enum(["weekly", "monthly"]),
  minimumCents: z.number().int().min(0).max(10_000_000),
  release: z.enum(["approval", "automatic"]),
  /** A refund returns the commission in proportion (with all fees: the platform bears what the provider keeps) or keeps it. */
  refundCommission: z.enum(["proportional", "keep"]),
  /**
   * After this many refunds within `days`, by one buyer or of one organisation's sales, further
   * refunds keep the commission; 0 turns a limit off.
   */
  refundLimit: z
    .object({
      buyer: z.number().int().min(0).max(1000),
      organisation: z.number().int().min(0).max(100_000),
      days: z.number().int().min(1).max(3650),
    })
    .default({ buyer: 3, organisation: 20, days: 365 }),
  disputeCostsBy: z.enum(["organisation", "platform"]),
  /** After this many days a negative balance not set off is shown as a claim. */
  claimDays: z.number().int().min(1).max(3650),
  statements: z.enum(["self_billing", "organisation_invoices"]),
  /** The seller's fields required before paying out. */
  sellerRequired: z
    .array(z.lazy(() => SellerField))
    .transform((v) => [...new Set(v)])
    .default(() => [...defaultSellerRequired]),
  /** The host's bank account the SEPA file of a manual run pays from. */
  payoutAccount: z
    .object({
      name: z.string().trim().min(1).max(70),
      iban: z
        .string()
        .trim()
        .refine((v) => validIban(v), "not a valid IBAN")
        .transform((v) => v.replace(/\s+/g, "").toUpperCase()),
      bic: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z0-9]{8}([A-Z0-9]{3})?$/, "a BIC has 8 or 11 characters")
        .nullable()
        .optional(),
    })
    .nullable()
    .default(null),
  /** Who calculates tax and issues the invoices of marketplace sales. */
  invoicing: z.enum(["stripe", "academy"]).default("stripe"),
  /** The providers through which buyers may pay with Klarna; none until the host turns it on. */
  klarna: z
    .array(KlarnaProvider)
    .max(klarnaProviders.length)
    .transform((v) => [...new Set(v)])
    .default([]),
  /** The platform as issuer of its own invoices (resale sales, commission invoices). */
  issuer: z
    .object({
      name: z.string().trim().min(1).max(200),
      address: z.string().trim().max(500).default(""),
      vatNumber: z.string().trim().max(30).nullable().optional(),
      registrationNumber: z.string().trim().max(50).nullable().optional(),
    })
    .nullable()
    .default(null),
});
export type MarketplacePayouts = z.output<typeof MarketplacePayouts>;
/** An organisation's marketplace balance (ADR 0205): its share of marketplace sales, less refunds (and later payouts). */
export interface MarketplaceBalance {
  /** Not yet payable: inside the hold days, or before the live session. */
  heldCents: number;
  /** Payable now; negative after refunds of shares already paid out. */
  availableCents: number;
  totalCents: number;
  /** The platform's commission on these sales, net of returned commission. */
  commissionCents: number;
  currency: string;
}
export interface MarketplaceEntryView {
  id: string;
  kind: "opening" | "sale" | "refund" | "dispute" | "dispute_won" | "adjustment" | "payout";
  orderId: string | null;
  /** What was sold: course, live session or mentoring package. */
  item: string | null;
  grossCents: number;
  taxCents: number;
  netCents: number;
  commissionCents: number;
  shareCents: number;
  currency: string;
  availableAt: string;
  occurredAt: string;
}
/** Admin → Sales → Marktplatz-Abrechnung: the organisation's terms, balance and entries. */
export interface MarketplaceStatementView {
  /** Whether the organisation sells through the marketplace now. */
  sellsThrough: boolean;
  terms: { saleModel: SaleModel; commissionBps: number; commissionFixedCents: number; holdDays: number } | null;
  balance: MarketplaceBalance;
  entries: MarketplaceEntryView[];
  /** What is still missing for payouts. */
  seller: { complete: boolean; missing: SellerField[]; selfBillingNeeded: boolean };
}
// ── Sellers' data (ADR 0205) ─────────────────────────────────────────────

/** The seller's fields a host can require before paying out. */
export const sellerFields = [
  "legal_name",
  "address",
  "country",
  "tax_number",
  "vat_number",
  "registration_number",
  "iban",
] as const;
export const SellerField = z.enum(sellerFields);
export type SellerField = z.infer<typeof SellerField>;
export const defaultSellerRequired: SellerField[] = ["legal_name", "address", "country", "tax_number", "iban"];

/** An IBAN by its check digits (ISO 13616, mod 97). */
export function validIban(value: string): boolean {
  const iban = value.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rest = 0;
  for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  return rest === 1;
}

const text = (max: number) => z.string().trim().max(max).nullable().optional();
/** Left out, a field stays as it is; null clears it. */
export const SaveMarketplaceSeller = z.object({
  legalName: text(200),
  addressLine1: text(200),
  addressLine2: text(200),
  postalCode: text(20),
  city: text(100),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "a two-letter country code")
    .nullable()
    .optional(),
  taxNumber: z.string().trim().min(3).max(40).nullable().optional(),
  vatNumber: text(30),
  registrationNumber: text(50),
  iban: z
    .string()
    .trim()
    .refine(validIban, "not a valid IBAN")
    .transform((v) => v.replace(/\s+/g, "").toUpperCase())
    .nullable()
    .optional(),
  vatNote: text(500),
  /** The organisation charges VAT on its sales; false: its invoices carry none. */
  chargesVat: z.boolean().optional(),
});
export type SaveMarketplaceSeller = z.input<typeof SaveMarketplaceSeller>;
export type SavedMarketplaceSeller = z.output<typeof SaveMarketplaceSeller>;
export const SelfBillingRequest = z.object({ agree: z.boolean() });
export type SelfBillingRequest = z.input<typeof SelfBillingRequest>;

/** Admin → Sales → Verkäuferdaten: what the organisation entered (tax number and IBAN only as hints), and what is missing. */
export interface MarketplaceSellerView {
  legalName: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  postalCode: string | null;
  city: string | null;
  country: string | null;
  taxNumberHint: string | null;
  vatNumber: string | null;
  registrationNumber: string | null;
  ibanHint: string | null;
  vatNote: string | null;
  chargesVat: boolean;
  /** Self-billing needs the organisation's agreement where the platform bills that way. */
  selfBilling: { needed: boolean; agreedAt: string | null; agreedBy: string | null };
  required: SellerField[];
  missing: SellerField[];
  /** Required fields filled and, where needed, self-billing agreed: payouts can go out. */
  complete: boolean;
  updatedAt: string | null;
}

// ── Payout runs (ADR 0205) ───────────────────────────────────────────────

export const payoutStatuses = ["prepared", "withheld", "released", "paid", "failed", "cancelled"] as const;
export type PayoutStatus = (typeof payoutStatuses)[number];
/** Why a payout waits: a missing seller field, self-billing not agreed, or no ready account at the provider. */
export type PayoutWithheld =
  | SellerField
  | "self_billing"
  | "stripe_account"
  | "mollie_account"
  | "mangopay_account"
  | "adyen_account"
  | "viva_account";

export interface PayoutView {
  id: string;
  tenantId: string;
  slug: string;
  name: string;
  amountCents: number;
  currency: string;
  status: PayoutStatus;
  withheld: PayoutWithheld[];
  statementNumber: string | null;
  paidAt: string | null;
  failedReason: string | null;
}
export interface PayoutRunView {
  id: string;
  number: number;
  provider: MarketplaceProvider;
  status: "prepared" | "released" | "cancelled";
  cutoff: string;
  preparedAt: string;
  /** Null: prepared on schedule. */
  preparedBy: string | null;
  releasedAt: string | null;
  releasedBy: string | null;
  payouts: PayoutView[];
}
/** Admin → Sales: the organisation's payouts, each with its statement. */
export interface OrganisationPayoutView {
  id: string;
  runNumber: number;
  amountCents: number;
  currency: string;
  status: PayoutStatus;
  withheld: PayoutWithheld[];
  statementNumber: string | null;
  createdAt: string;
  paidAt: string | null;
}
// ── Stripe Connect (ADR 0205) ───────────────────────────────────────────

/** Admin → Sales: the organisation's account at Stripe for marketplace payouts. */
export interface ConnectedAccountView {
  /** The platform lets the organisation be paid through Stripe. */
  allowed: boolean;
  /** The platform's own Stripe account is connected (needed to connect organisations). */
  platformReady: boolean;
  accountId: string | null;
  status: {
    charges: boolean;
    transfers: boolean;
    payouts: boolean;
    due: number;
    dashboard: "express" | "full" | "none";
    checkedAt: string;
  } | null;
  /** The providers the organisation may be paid through, and the one it chose (null: the first that fits). */
  providers: MarketplaceProvider[];
  /** Providers its terms name that the platform hasn't set up yet: the portal says so (PlatformNotSetUp). */
  missingAtPlatform?: MarketplaceProvider[];
  payoutProvider: MarketplaceProvider | null;
  /** Who sells: with agency buyers pay into the account, with resale the platform pays the share into it. */
  saleModel: SaleModel;
}
export const PayoutProviderRequest = z.object({ provider: MarketplaceProvider.nullable() });
export type PayoutProviderRequest = z.input<typeof PayoutProviderRequest>;
/** Admin → Sales: the organisation's own Mollie account for the marketplace (ADR 0205), connected through Mollie's OAuth. */
export interface MollieAccountView {
  /** The platform lets the organisation sell or be paid through Mollie. */
  allowed: boolean;
  /** The platform's Mollie account and its OAuth app are set up. */
  platformReady: boolean;
  organizationId: string | null;
  status: { onboarding: string; payments: boolean; settlements: boolean; checkedAt: string } | null;
  saleModel: SaleModel;
  /** What the account is for now (ADR 0268): the marketplace, or the organisation's own sales outside it. */
  use?: "marketplace" | "own";
  /** Klarna is on in its Mollie account for its own sales; buyers give their address for it. */
  ownKlarna?: boolean;
  /** The connection allows course subscriptions (ADR 0270); one made before needs connecting again. */
  subscriptions?: boolean;
}
export const MollieOwnOptionsRequest = z.object({ klarna: z.boolean() });
export type MollieOwnOptionsRequest = z.input<typeof MollieOwnOptionsRequest>;
/** The organisation's state at Mangopay: its user, the verification of the business, its payout recipient. */
export interface MangopayAccountStatus {
  /** PENDING_USER_ACTION until the organisation has authenticated itself, then ACTIVE. */
  userStatus: string;
  /** LIGHT until the business is verified, then REGULAR. */
  kycLevel: string;
  /** The last hosted verification: PENDING, REVIEW, VALIDATED, REFUSED, EXPIRED … */
  verification: string | null;
  verificationId: string | null;
  /** The payout recipient (its bank account): PENDING, ACTIVE, CANCELED … */
  recipient: string | null;
  checkedAt: string;
}
/** What the organisation does next at Mangopay. */
export const mangopaySteps = ["connect", "authenticate", "verify", "recipient"] as const;
export type MangopayStep = (typeof mangopaySteps)[number];

/** Admin → Sales: the organisation's account at the platform's Mangopay (ADR 0205). */
export interface MangopayAccountView {
  /** The platform lets the organisation sell or be paid through Mangopay. */
  allowed: boolean;
  /** The platform's Mangopay account is set up. */
  platformReady: boolean;
  connected: boolean;
  status: MangopayAccountStatus | null;
  next: MangopayStep | null;
  /** Verified: payments can name it as beneficiary; payable: its wallet can be wired to its bank account. */
  ready: { payments: boolean; payouts: boolean };
  /** Seller data Mangopay needs that is still empty (Admin → Sales → Verkäuferdaten). */
  sellerMissing: SellerField[];
  saleModel: SaleModel;
}
/** Admin → Sales: the organisation's account holder at the platform's Adyen (ADR 0205). */
export interface AdyenAccountView {
  /** The platform lets the organisation sell or be paid through Adyen. */
  allowed: boolean;
  platformReady: boolean;
  connected: boolean;
  status: {
    accountHolder: string;
    payments: boolean;
    payouts: boolean;
    transferInstrumentId: string | null;
    verification: string | null;
    problems: string[];
    checkedAt: string;
  } | null;
  /** Seller data Adyen's onboarding starts from that is still empty (Admin → Sales → Verkäuferdaten). */
  sellerMissing: SellerField[];
  saleModel: SaleModel;
}
/** Admin → Sales: the organisation's account at the platform's Viva.com (ADR 0205). */
export interface VivaAccountView {
  /** The platform lets the organisation sell or be paid through Viva. */
  allowed: boolean;
  /** The platform has the Viva account the organisation's sale model needs. */
  platformReady: boolean;
  connected: boolean;
  /** A connected account of the marketplace (resale) or a merchant of the ISV account (agency). */
  kind: "marketplace" | "isv";
  /** The account was opened for the other sale model: forget it and open it again. */
  kindMismatch: boolean;
  accountId: string | null;
  status: { verified: boolean; acquiringEnabled: boolean; merchantId: string | null; checkedAt: string } | null;
  /** Payments (agency) or payouts (resale) go through Viva. */
  ready: boolean;
  /** Seller data a connected account starts from that is still empty (Admin → Sales → Verkäuferdaten). */
  sellerMissing: SellerField[];
  saleModel: SaleModel;
  /** Viva's demo: its invitation pages don't work there, the account is linked by its id. */
  demo: boolean;
}

export const mangopayLegalPersonTypes = ["BUSINESS", "ORGANIZATION", "SOLETRADER", "PARTNERSHIP"] as const;
/**
 * Opens the organisation's account at Mangopay: the kind of legal person and its legal
 * representative (who authenticates at Mangopay). Passed on to Mangopay, not kept by Academy.
 */
export const ConnectMangopay = z.object({
  legalPersonType: z.enum(mangopayLegalPersonTypes),
  representative: z.object({
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().min(1).max(100),
    email: z.email().max(200),
    birthday: z.iso.date(),
    nationality: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{2}$/)
      .transform((v) => v.toUpperCase()),
    countryOfResidence: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{2}$/)
      .transform((v) => v.toUpperCase()),
  }),
});
export type ConnectMangopay = z.input<typeof ConnectMangopay>;

/**
 * The platform's vouchers (ADR 0222): a percentage or an amount off Pro (learners), an
 * organisation's plan or a course on request; for anyone with the code, one learner or one
 * organisation. On a subscription they work once or for a number of months, entered when buying or
 * later, then from the next payment on. A voucher of `points` (ADR 0437) takes nothing off: a
 * learner redeems it for course points that last `pointsDays`; it is only ever handed out free.
 */
export const platformVoucherKinds = ["premium", "organisation_plan", "course_request", "points"] as const;
export type PlatformVoucherKind = (typeof platformVoucherKinds)[number];

/** A voucher entered on a running subscription: it works from the next payment on. */
export const RedeemVoucherRequest = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{4,32}$/, "4 to 32 letters, digits or dashes"),
});
export type RedeemVoucherRequest = z.input<typeof RedeemVoucherRequest>;

/** The voucher a subscription runs with: its terms and, for a number of months, about when it ends. */
export interface SubscriptionVoucher {
  code: string;
  percentOff: number | null;
  amountOffCents: number | null;
  currency: string | null;
  duration: "once" | "months";
  months: number | null;
  until: string | null;
}

// ── Claims (ADR 0205) ───────────────────────────────────────────────────

// ── Tax rates and invoices (ADR 0205) ────────────────────────────────────

export const taxKinds = ["*", "course", "live", "mentoring", "commission"] as const;
/** A rate the host keeps; '*' stands for any other country or kind. No country's rules are built in. */
export const TaxRate = z.object({
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^(\*|[A-Z]{2})$/, "a two-letter country code or *"),
  kind: z.enum(taxKinds),
  /** Basis points: 2400 = 24 %. Prices are gross; the tax is the share of the price. */
  rateBps: z.number().int().min(0).max(10000),
  note: z.string().trim().max(300).nullable().optional(),
});
export type TaxRate = z.output<typeof TaxRate>;
/**
 * The providers an organisation can sell with on its own account, outside the marketplace (ADR 0259).
 * Mangopay is a product for platforms, not a merchant account, so it isn't one of them.
 */
export const ownProviders = ["stripe", "mollie", "viva", "adyen"] as const;
export const OwnProvider = z.enum(ownProviders);
export type OwnProvider = z.infer<typeof OwnProvider>;
export const OwnProviderRequest = z.object({ provider: OwnProvider });
export type OwnProviderRequest = z.input<typeof OwnProviderRequest>;

/** Admin → Sales → Payments: the organisation's own Viva merchant account (ADR 0271). */
export interface OwnVivaView {
  /** The platform lets the organisation sell with its own account. */
  allowed: boolean;
  connected: boolean;
  /** Viva's live system; false: its demo. */
  live: boolean | null;
  merchantId: string | null;
  clientId: string | null;
  /** The end of the client secret, so the admin recognises it; never the secrets themselves. */
  keyHint: string | null;
  checkedAt: string | null;
  /** Academy's payment source is open in the account: Viva sends buyers back to Academy. */
  sourceReady: boolean;
  /** The webhook address to create in the Viva dashboard, with these events. */
  webhookUrl: string;
  webhookEvents: string[];
  /** When Viva last checked that address and got the account's key. */
  webhookCheckedAt: string | null;
  /** Klarna is on in its Viva account. */
  klarna: boolean;
  /** It can sell with Viva: credentials checked, payment source open, webhook address checked by Viva. */
  ready: boolean;
}
/** Everything is entered again on a change; the credentials are checked with Viva before they are stored. */
export const SaveOwnViva = z.object({
  live: z.boolean(),
  merchantId: z.uuid(),
  apiKey: vivaSecret,
  clientId: vivaId,
  clientSecret: vivaSecret,
});
export type SaveOwnViva = z.input<typeof SaveOwnViva>;
export const OwnVivaOptionsRequest = z.object({ klarna: z.boolean() });

/** Admin → Sales → Payments: the organisation's own Adyen merchant account (ADR 0273). */
export interface OwnAdyenView {
  /** The platform lets the organisation sell with its own account. */
  allowed: boolean;
  connected: boolean;
  /** Adyen's live system; false: its test system. */
  live: boolean | null;
  livePrefix: string | null;
  merchantAccount: string | null;
  /** The end of the API key, so the admin recognises it; never the keys themselves. */
  keyHint: string | null;
  checkedAt: string | null;
  /** The address of the standard webhook to create in the Customer Area, with these events. */
  webhookUrl: string;
  webhookEvents: string[];
  /** When a webhook signed with its HMAC key last arrived. */
  webhookCheckedAt: string | null;
  /** Klarna is on in its Adyen account. */
  klarna: boolean;
  /** It can sell with Adyen: key checked, and a signed webhook arrived. */
  ready: boolean;
}
/** Everything is entered again on a change; the key is checked with Adyen before it is stored. */
export const SaveOwnAdyen = z
  .object({
    live: z.boolean(),
    /** The prefix of the live Checkout address, from the Customer Area (Developers → API URLs); live only. */
    livePrefix: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9-]{3,80}$/)
      .nullable()
      .default(null),
    merchantAccount: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_.-]{2,80}$/),
    apiKey: z.string().trim().min(20).max(500),
    /** The standard webhook's HMAC key, hex as the Customer Area shows it. */
    hmacKey: z
      .string()
      .trim()
      .regex(/^([0-9A-Fa-f]{2}){16,64}$/),
  })
  .refine((s) => s.live === (s.livePrefix !== null), {
    path: ["livePrefix"],
    message: "a live account needs its Checkout URL prefix; a test account none",
  });
export type SaveOwnAdyen = z.input<typeof SaveOwnAdyen>;
export const OwnAdyenOptionsRequest = z.object({ klarna: z.boolean() });
export type OwnAdyenOptionsRequest = z.input<typeof OwnAdyenOptionsRequest>;
export type OwnVivaOptionsRequest = z.input<typeof OwnVivaOptionsRequest>;

/** The kinds an organisation's own rates are for: it sells courses, live sessions and mentoring, no commission. */
export const organisationTaxKinds = ["*", "course", "live", "mentoring"] as const;
/** An organisation's own rate for Academy's invoices in its name (ADR 0259); '*' stands for any other country or kind. */
export const OrganisationTaxRate = TaxRate.extend({ kind: z.enum(organisationTaxKinds) });
export type OrganisationTaxRate = z.output<typeof OrganisationTaxRate>;
export const SaveOrganisationTaxRates = z.object({ rates: z.array(OrganisationTaxRate).max(500) });
export type SaveOrganisationTaxRates = z.input<typeof SaveOrganisationTaxRates>;

/** Admin → Sales: the platform's monthly commission invoice for sales with the organisation as seller. */
export interface CommissionInvoiceView {
  month: string;
  /** Null until the month is over and the invoice is issued. */
  number: string | null;
  /**
   * A corrective invoice for sales whose payment notice came after the month's invoice (ADR 0552): the number of the
   * month's invoice it corrects. With `number` null it is not issued yet; the next run issues it.
   */
  corrects: string | null;
  grossCents: number;
  taxCents: number;
  currency: string;
  /** A month's invoice not yet issued and the month is over (in the company's zone): it can be issued now. */
  issuable: boolean;
  /** Not yet issued: the company's day from which it can be (YYYY-MM-DD); null once issued. */
  issuableFrom: string | null;
}

// ── The yearly sellers' report (ADR 0205) ────────────────────────────────

/** One quarter of a seller's marketplace sales. */
export interface SellerQuarter {
  /** What the buyers paid for its sales, less refunds and disputes. */
  grossCents: number;
  /** What was paid or credited to the seller: the gross (as agency) or the net (as resale), less the commission. */
  considerationCents: number;
  /** The platform's commission withheld. */
  feesCents: number;
  /** Tax in the sales (where known). */
  taxCents: number;
  /** Sales, less those fully refunded. */
  activities: number;
}
/** A seller's year: who it is (tax number and IBAN only as hints here) and its four quarters. */
export interface SellerReportRow {
  tenantId: string;
  slug: string;
  name: string;
  legalName: string | null;
  country: string | null;
  vatNumber: string | null;
  registrationNumber: string | null;
  taxNumberHint: string | null;
  ibanHint: string | null;
  /** Required seller data still missing. */
  missing: SellerField[];
  currency: string;
  quarters: [SellerQuarter, SellerQuarter, SellerQuarter, SellerQuarter];
}
export interface SellerReportView {
  year: number;
  /** The company's year now (its zone, UTC): the newest a report can be asked for. */
  currentYear: number;
  sellers: SellerReportRow[];
}
