// The payout settings the Mollie marketplace tests save; marketplace-mollie.test.ts, -selling and -own import it.

/** The marketplace's payout settings for the given providers, as the Mollie tests save them. */
export const payouts = (providers: string[]) => ({
  providers,
  stripe: { dashboard: "express", losses: "stripe", agencyCharge: "direct" },
  commission: { bps: 1000, fixedCents: 50, providerFeesBy: "platform" },
  holdDays: 0,
  interval: "monthly",
  minimumCents: 0,
  release: "approval",
  refundCommission: "proportional",
  disputeCostsBy: "organisation",
  claimDays: 60,
  statements: "organisation_invoices",
  sellerRequired: [],
  invoicing: "academy",
  issuer: { name: "Platform B.V.", address: "Keizersgracht 1, Amsterdam" },
});
