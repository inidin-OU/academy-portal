/** The scopes, credential hints and currency amounts used to connect a Mollie account and take payments. */
/** The provider's JSON response before a purchase-specific check reads it. */
export type MollieObject = Record<string, any>;

/** What course subscriptions on an organisation's own account need on top (ADR 0270): its customers, their mandates, subscriptions. */
export const SUBSCRIPTION_SCOPES = [
  "customers.read",
  "customers.write",
  "mandates.read",
  "subscriptions.read",
  "subscriptions.write",
] as const;
/** What an OAuth app asks an organisation for: its organisation and onboarding, profiles, payments and refunds on its account, and subscriptions. */
export const MOLLIE_SCOPES = [
  "organizations.read",
  "onboarding.read",
  "profiles.read",
  "payments.read",
  "payments.write",
  "refunds.read",
  ...SUBSCRIPTION_SCOPES,
] as const;
/** Whether a connection's scopes (as Mollie granted them, space-separated) allow subscriptions; unknown for connections made before ADR 0270. */
export const allowsSubscriptions = (scopes: string | null | undefined) => {
  const granted = new Set((scopes ?? "").split(/\s+/));
  return SUBSCRIPTION_SCOPES.every((s) => granted.has(s));
};

/** Whether an API key is one of Mollie's test keys. */
export const isTestKey = (apiKey: string) => apiKey.startsWith("test_");
/** The start and the last four characters of a key, for showing which key is set. */
export const mollieKeyHint = (apiKey: string) => `${apiKey.slice(0, 7)}…${apiKey.slice(-4)}`;

/** Mollie's amounts: the currency in capitals and the value with two decimals as a string. */
export const toAmount = (cents: number, currency: string) => ({
  currency: currency.toUpperCase(),
  value: (cents / 100).toFixed(2),
});
/** Cents from one of Mollie's amounts; nothing given is 0. */
export const centsOf = (a: { value?: string } | null | undefined) => (a?.value ? Math.round(Number(a.value) * 100) : 0);

/** The buyer as Mollie's checkout knew them: their email, a Klarna payer's billing address, the country Mollie detected or the card's. */
export function buyerOfPayment(
  payment: MollieObject,
  email: string | null,
): { name: string | null; email: string | null; address: string | null; country: string | null; vatId: string | null } {
  const b = payment.billingAddress;
  const name = b?.givenName ? `${b.givenName} ${b.familyName ?? ""}`.trim() : null;
  return {
    name: name ?? payment.details?.consumerName ?? payment.details?.cardHolder ?? null,
    email,
    address: b?.streetAndNumber
      ? [b.streetAndNumber, b.streetAdditional, `${b.postalCode ?? ""} ${b.city ?? ""}`.trim()]
          .filter(Boolean)
          .join("\n")
      : null,
    country: b?.country ?? payment.countryCode ?? payment.details?.cardCountryCode ?? null,
    vatId: null,
  };
}
