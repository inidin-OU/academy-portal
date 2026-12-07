/** An organisation's own payment setup: its Stripe account, invoicing and VAT, and how it sells (ADR 0200). */
import { z } from "zod";
import type { OwnProvider } from "../platform-finance";

/** The organisation's Stripe keys and its invoice and VAT options. */
export const PaymentSettingsRequest = z.object({
  /** Leave both keys out to change only the options. */
  secretKey: z
    .string()
    .trim()
    .regex(/^(sk|rk)_(test|live)_[A-Za-z0-9]{10,}$/, "a Stripe secret key starts with sk_live_, sk_test_ or rk_")
    .optional(),
  webhookSecret: z
    .string()
    .trim()
    .regex(/^whsec_[A-Za-z0-9+/=]{10,}$/, "a webhook signing secret starts with whsec_")
    .optional(),
  automaticTax: z.boolean().default(false),
  invoices: z.boolean().default(false),
  /** The organisation charges no VAT, e.g. under its country's small-business scheme: Stripe Tax stays off. */
  smallBusiness: z.boolean().default(false),
  /** The note on every invoice, in the organisation's own words (ADR 0205); left out, it stays as it is. */
  invoiceNote: z.string().trim().max(500).nullable().optional(),
  /**
   * Why it charges no VAT, in its own words (e.g. "Steuerbefreit nach § 19 UStG"), shown under every
   * price while `smallBusiness` is on (ADR 0287); left out, it stays as it is.
   */
  vatNote: z.string().trim().max(300).nullable().optional(),
});
/** The payment settings as sent, before defaults apply. */
export type PaymentSettingsRequest = z.input<typeof PaymentSettingsRequest>;

/** How an organisation sells (ADR 0200): with its own Stripe account, or through the platform's marketplace. */
export const PaymentRoute = z.enum(["own", "marketplace"]);
/** How an organisation sells, as parsed. */
export type PaymentRoute = z.infer<typeof PaymentRoute>;
/** The organisation's choice of how it sells. */
export const PaymentRouteRequest = z.object({ route: PaymentRoute });
/** The choice of how it sells, as sent. */
export type PaymentRouteRequest = z.input<typeof PaymentRouteRequest>;

/** The organisation's payment setup as its administrators see it. */
export interface PaymentSettingsView {
  /** Which Stripe account sells now: the organisation's own, the platform's as a marketplace (ADR 0200), or none. */
  source: "organisation" | "marketplace" | null;
  /**
   * The ways the platform lets the organisation sell, the one it chose and the one that applies.
   * Without the marketplace only its own account is allowed. `marketplaceReady`: the platform's
   * account is connected.
   */
  route: {
    allowed: { own: boolean; marketplace: boolean };
    choice: PaymentRoute | null;
    current: PaymentRoute | null;
    marketplaceReady: boolean;
  };
  account: { id: string | null; name: string | null; keyHint: string; livemode: boolean; updatedAt: string } | null;
  automaticTax: boolean;
  invoices: boolean;
  /** The organisation charges no VAT (Stripe Tax off). */
  smallBusiness: boolean;
  /** The note on every invoice, in the organisation's own words. */
  invoiceNote: string | null;
  /** Why it charges no VAT, in its own words, under every price while `smallBusiness` is on (ADR 0287). */
  vatNote: string | null;
  /**
   * Payment on invoice (ADR 0023): book now, pay by transfer within `dueDays`; access on booking or
   * on payment. Only with the organisation's own Stripe account (`available`).
   */
  invoicePayment: { available: boolean; enabled: boolean; dueDays: number; access: "booking" | "payment" };
  /** Endpoint to add in the organisation's Stripe dashboard. */
  webhookUrl: string;
  webhookEvents: string[];
  /**
   * The provider it sells with on its own account (ADR 0259), and those it can choose: the ones
   * whose integration exists and whose account is connected.
   */
  ownProvider: { current: OwnProvider; choices: OwnProvider[] };
  /**
   * Academy issues the invoices in the organisation's name (no Stripe invoicing): its own tax rates
   * apply where it keeps any.
   */
  academyInvoices: boolean;
}
