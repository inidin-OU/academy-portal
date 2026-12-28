/**
 * Mangopay for the marketplace (ADR 0205), over plain HTTPS like Academy's Stripe and
 * Mollie code (API v2.01). One account of the platform holds every user and wallet: the platform
 * authenticates with its client id and API key (OAuth client credentials) and acts for the
 * organisations through it. Organisations are legal users (owners) that authenticate themselves
 * (SCA) and are verified on Mangopay's hosted pages; buyers are payers. Mangopay's webhooks are not
 * signed and carry only an id, so Academy reads every object back before acting on it. Mangopay
 * has no idempotency keys: Academy records what it created and checks before creating again.
 */

import type { KlarnaPayer } from "@academy/contracts";
import { unreadBody } from "../logging/ignored.js";

export interface MangopayConfig {
  clientId: string;
  apiKey: string;
  sandbox: boolean;
  /** The API host: Mangopay's sandbox or production, or a test double. */
  apiUrl: string;
}

export class MangopayError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly type: string | null = null,
  ) {
    super(message);
  }
}

type Obj = Record<string, any>;

export const SANDBOX_URL = "https://api.sandbox.mangopay.com";
export const PRODUCTION_URL = "https://api.mangopay.com";
export const mangopayKeyHint = (apiKey: string) => `…${apiKey.slice(-4)}`;

/** Mangopay's amounts: integer minor units, the currency in capitals. */
export const money = (cents: number, currency: string) => ({ Currency: currency.toUpperCase(), Amount: cents });
export const centsOf = (m: { Amount?: number } | null | undefined) => (typeof m?.Amount === "number" ? m.Amount : 0);

const tokens = new Map<string, { token: string; until: number }>();

/** An access token for the platform's account, kept for its life (Mangopay limits how often one is asked for). */
async function accessToken(cfg: MangopayConfig, fresh = false): Promise<string> {
  const key = `${cfg.apiUrl}|${cfg.clientId}|${cfg.apiKey}`;
  const hit = tokens.get(key);
  if (!fresh && hit && hit.until > Date.now()) return hit.token;
  const res = await fetch(`${cfg.apiUrl}/v2.01/oauth/token`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${cfg.clientId}:${cfg.apiKey}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(20_000),
  });
  const out = (await res.json().catch(unreadBody("payments.mangopay", {}))) as Obj;
  if (!res.ok || typeof out.access_token !== "string") {
    throw new MangopayError(
      res.status === 400 ? 401 : res.status,
      String(out.Message ?? out.error_description ?? out.error ?? `Mangopay answered ${res.status}`),
      out.Type ?? out.error ?? null,
    );
  }
  tokens.set(key, {
    token: out.access_token,
    until: Date.now() + Math.max(60, Number(out.expires_in ?? 1200) - 60) * 1000,
  });
  return out.access_token;
}
export const forgetTokens = () => tokens.clear();

async function call(
  cfg: MangopayConfig,
  method: "GET" | "POST" | "PUT",
  path: string,
  body?: unknown,
  retried = false,
): Promise<any> {
  const res = await fetch(`${cfg.apiUrl}/v2.01/${encodeURIComponent(cfg.clientId)}/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${await accessToken(cfg, retried)}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  // A token that ran out early: once more with a new one.
  if (res.status === 401 && !retried) return call(cfg, method, path, body, true);
  const out = (await res.json().catch(unreadBody("payments.mangopay", {}))) as Obj;
  if (!res.ok) {
    const fields = out.errors ?? out.Errors;
    const detail =
      fields && typeof fields === "object"
        ? `: ${Object.entries(fields)
            .map(([k, v]) => `${k} ${String(v)}`)
            .join("; ")}`
        : "";
    throw new MangopayError(
      res.status,
      `${String(out.Message ?? `Mangopay answered ${res.status}`)}${detail}`.slice(0, 500),
      out.Type ?? null,
    );
  }
  return out;
}

/** Checks the client id and API key: Mangopay gives a token only for a valid pair. */
export async function checkCredentials(cfg: MangopayConfig): Promise<void> {
  await accessToken(cfg, true);
}

// ── Users ──

export interface Address {
  AddressLine1: string;
  AddressLine2?: string | null;
  City: string;
  PostalCode: string;
  Country: string;
}
export type LegalPersonType = "BUSINESS" | "ORGANIZATION" | "SOLETRADER" | "PARTNERSHIP";

export interface LegalOwner {
  name: string;
  legalPersonType: LegalPersonType;
  email: string;
  companyNumber: string | null;
  address: Address;
  representative: {
    firstName: string;
    lastName: string;
    email: string;
    birthday: number;
    nationality: string;
    countryOfResidence: string;
  };
  tag: string;
}

export interface MangopayUser {
  id: string;
  userStatus: string;
  kycLevel: string;
  pendingUrl: string | null;
}
const userOf = (u: Obj): MangopayUser => ({
  id: String(u.Id),
  userStatus: String(u.UserStatus ?? ""),
  kycLevel: String(u.KYCLevel ?? "LIGHT"),
  pendingUrl: u.PendingUserAction?.RedirectUrl ?? null,
});

/** The organisation as an owner: it accepts Mangopay's terms and authenticates itself (the link it gets lasts ten minutes). */
export async function createLegalOwner(cfg: MangopayConfig, o: LegalOwner): Promise<MangopayUser> {
  const r = o.representative;
  return userOf(
    await call(cfg, "POST", "sca/users/legal", {
      UserCategory: "OWNER",
      ScaContext: "USER_PRESENT",
      TermsAndConditionsAccepted: true,
      Name: o.name.slice(0, 255),
      LegalPersonType: o.legalPersonType,
      Email: o.email,
      ...(o.companyNumber ? { CompanyNumber: o.companyNumber } : {}),
      HeadquartersAddress: o.address,
      LegalRepresentative: {
        FirstName: r.firstName,
        LastName: r.lastName,
        Email: r.email,
        Birthday: r.birthday,
        Nationality: r.nationality,
        CountryOfResidence: r.countryOfResidence,
      },
      Tag: o.tag,
    }),
  );
}

/** A buyer as a payer: a name and an email are enough; payers authenticate nothing at Mangopay. */
export async function createPayer(
  cfg: MangopayConfig,
  p: { firstName: string; lastName: string; email: string; tag: string },
): Promise<string> {
  const u = await call(cfg, "POST", "sca/users/natural", {
    UserCategory: "PAYER",
    TermsAndConditionsAccepted: false,
    FirstName: p.firstName.slice(0, 100),
    LastName: p.lastName.slice(0, 100),
    Email: p.email,
    Tag: p.tag,
  });
  return String(u.Id);
}

export const getUser = async (cfg: MangopayConfig, userId: string) =>
  userOf(await call(cfg, "GET", `sca/users/${encodeURIComponent(userId)}`));

/** A new link for the owner's authentication (enrolment), when the last one ran out. */
export async function enrollmentUrl(cfg: MangopayConfig, userId: string): Promise<string> {
  const r = await call(cfg, "POST", `sca/users/${encodeURIComponent(userId)}/enrollment`);
  const url = r.PendingUserAction?.RedirectUrl;
  if (typeof url !== "string") throw new MangopayError(502, "Mangopay returned no authentication link");
  return url;
}

/** Mangopay's pages for authentication send the person back to `returnUrl` (its exact name). */
export function withReturn(url: string, returnUrl: string): string {
  const u = new URL(url);
  u.searchParams.set("returnUrl", returnUrl);
  return u.toString();
}

export async function createWallet(
  cfg: MangopayConfig,
  w: { ownerId: string; currency: string; description: string; tag: string },
): Promise<string> {
  const r = await call(cfg, "POST", "wallets", {
    Owners: [w.ownerId],
    Currency: w.currency.toUpperCase(),
    Description: w.description.slice(0, 255),
    Tag: w.tag,
  });
  return String(r.Id);
}

// ── Verification (hosted KYC/KYB) ──

const IDV_LANGUAGES: Record<string, string> = { de: "de-DE", en: "en-US", es: "es-ES", fr: "fr-FR", it: "it-IT" };

export interface IdvSession {
  id: string;
  status: string;
  hostedUrl: string | null;
}
const idvOf = (s: Obj): IdvSession => ({
  id: String(s.Id),
  status: String(s.Status ?? "PENDING"),
  hostedUrl: s.HostedUrl ?? null,
});

/** Mangopay's hosted verification of the business; a session still open is returned again. */
export async function createIdvSession(
  cfg: MangopayConfig,
  userId: string,
  p: { returnUrl: string; locale: string | null; tag: string },
): Promise<IdvSession> {
  const lang = IDV_LANGUAGES[p.locale?.slice(0, 2) ?? ""];
  return idvOf(
    await call(cfg, "POST", `users/${encodeURIComponent(userId)}/identity-verifications`, {
      ReturnUrl: p.returnUrl,
      Tag: p.tag,
      ...(lang ? { SessionLanguage: lang } : {}),
    }),
  );
}
export const getIdvSession = async (cfg: MangopayConfig, id: string) =>
  idvOf(await call(cfg, "GET", `identity-verifications/${encodeURIComponent(id)}`));

// ── Payout recipients ──

export interface Recipient {
  id: string;
  status: string;
  pendingUrl: string | null;
}
const recipientOf = (r: Obj): Recipient => ({
  id: String(r.Id),
  status: String(r.Status ?? "PENDING"),
  pendingUrl: r.PendingUserAction?.RedirectUrl ?? null,
});

/** The organisation's bank account as a payout recipient (EUR to an IBAN); the owner confirms it with its authentication. */
export async function createRecipient(
  cfg: MangopayConfig,
  userId: string,
  r: { name: string; iban: string; currency: string; country: string; address: Address; tag: string },
): Promise<Recipient> {
  const currency = r.currency.toUpperCase();
  return recipientOf(
    await call(cfg, "POST", `users/${encodeURIComponent(userId)}/recipients`, {
      DisplayName:
        r.name
          .replace(/[&,'/]/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 50) || "Academy",
      Currency: currency,
      Country: r.country,
      PayoutMethodType: "LocalBankTransfer",
      RecipientType: "Business",
      RecipientScope: "PAYOUT",
      ScaContext: "USER_PRESENT",
      BusinessRecipient: {
        BusinessName: r.name
          .replace(/[(),.:/]/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 255),
        Address: r.address,
      },
      LocalBankTransfer: { [currency]: { IBAN: r.iban.replace(/\s+/g, "").toUpperCase() } },
      Tag: r.tag,
    }),
  );
}
export const getRecipient = async (cfg: MangopayConfig, id: string) =>
  recipientOf(await call(cfg, "GET", `recipients/${encodeURIComponent(id)}`));

// ── Pay-ins, refunds, disputes ──

const CULTURES = new Set([
  "CS",
  "DA",
  "DE",
  "EL",
  "EN",
  "ES",
  "FI",
  "FR",
  "HU",
  "IT",
  "NL",
  "NO",
  "PL",
  "PT",
  "SK",
  "SV",
]);

/** A card payment on Mangopay's hosted page into the buyer's wallet; the page lasts 15 minutes. */
export async function createWebPayin(
  cfg: MangopayConfig,
  p: {
    authorId: string;
    walletId: string;
    amountCents: number;
    currency: string;
    returnUrl: string;
    locale: string | null;
    tag: string;
    beneficiaryId: string | null;
  },
): Promise<{ id: string; redirectUrl: string }> {
  const culture = (p.locale?.slice(0, 2) ?? "en").toUpperCase();
  const r = await call(cfg, "POST", "payins/card/web", {
    AuthorId: p.authorId,
    CreditedWalletId: p.walletId,
    DebitedFunds: money(p.amountCents, p.currency),
    Fees: money(0, p.currency),
    ReturnURL: p.returnUrl.slice(0, 220),
    CardType: "CB_VISA_MASTERCARD",
    Culture: CULTURES.has(culture) ? culture : "EN",
    Tag: p.tag,
    ...(p.beneficiaryId ? { FlowDescriptor: { Beneficiaries: [{ UserId: p.beneficiaryId }] } } : {}),
  });
  if (typeof r.RedirectURL !== "string")
    throw new MangopayError(502, String(r.ResultMessage ?? "Mangopay returned no payment page"));
  return { id: String(r.Id), redirectUrl: r.RedirectURL };
}

/**
 * A Klarna payment into the buyer's wallet: Klarna's page with the order's line and the payer's
 * name and billing address, which Klarna needs. The platform must be approved for Klarna at Mangopay.
 */
export async function createKlarnaPayin(
  cfg: MangopayConfig,
  p: {
    authorId: string;
    walletId: string;
    amountCents: number;
    currency: string;
    returnUrl: string;
    locale: string | null;
    tag: string;
    beneficiaryId: string | null;
    orderId: string;
    title: string;
    email: string;
    payer: KlarnaPayer;
  },
): Promise<{ id: string; redirectUrl: string }> {
  const culture = p.locale?.slice(0, 2).toUpperCase();
  const address = {
    AddressLine1: p.payer.line1,
    AddressLine2: p.payer.line2 ?? null,
    City: p.payer.city,
    PostalCode: p.payer.postalCode,
    Country: p.payer.country,
  };
  const r = await call(cfg, "POST", "payins/payment-methods/klarna", {
    AuthorId: p.authorId,
    CreditedWalletId: p.walletId,
    DebitedFunds: money(p.amountCents, p.currency),
    Fees: money(0, p.currency),
    ReturnURL: p.returnUrl.slice(0, 220),
    Tag: p.tag,
    Reference: p.orderId,
    Email: p.email,
    Country: p.payer.country,
    ...(culture && CULTURES.has(culture) ? { Culture: culture } : {}),
    Billing: { FirstName: p.payer.givenName, LastName: p.payer.familyName, Address: address },
    LineItems: [{ Name: p.title.slice(0, 255), Quantity: 1, UnitAmount: p.amountCents, TaxAmount: 0 }],
    ...(p.beneficiaryId ? { FlowDescriptor: { Beneficiaries: [{ UserId: p.beneficiaryId }] } } : {}),
  });
  if (typeof r.RedirectURL !== "string")
    throw new MangopayError(502, String(r.ResultMessage ?? "Mangopay returned no payment page"));
  return { id: String(r.Id), redirectUrl: r.RedirectURL };
}

export const getPayin = (cfg: MangopayConfig, id: string): Promise<Obj> =>
  call(cfg, "GET", `payins/${encodeURIComponent(id)}`);
export const getRefund = (cfg: MangopayConfig, id: string): Promise<Obj> =>
  call(cfg, "GET", `refunds/${encodeURIComponent(id)}`);
export const getDispute = (cfg: MangopayConfig, id: string): Promise<Obj> =>
  call(cfg, "GET", `disputes/${encodeURIComponent(id)}`);
export const getPayout = (cfg: MangopayConfig, id: string): Promise<Obj> =>
  call(cfg, "GET", `payouts/${encodeURIComponent(id)}`);

/** The pay-in's refunds that went through, in total. */
export async function refundedOf(cfg: MangopayConfig, payinId: string): Promise<number> {
  const list = (await call(cfg, "GET", `payins/${encodeURIComponent(payinId)}/refunds?Status=SUCCEEDED`)) as Obj[];
  return (Array.isArray(list) ? list : [])
    .filter((r) => r.Status === "SUCCEEDED")
    .reduce((s, r) => s + centsOf(r.DebitedFunds), 0);
}

export interface MangopayDispute {
  id: string;
  amountCents: number;
  status: string;
  result: string | null;
  repudiationId: string | null;
  type: string;
}
export const disputeOf = (d: Obj): MangopayDispute => ({
  id: String(d.Id),
  amountCents: centsOf(d.DisputedFunds),
  status: String(d.Status ?? ""),
  result: d.ResultCode ? String(d.ResultCode) : null,
  repudiationId: d.RepudiationId ? String(d.RepudiationId) : null,
  type: String(d.DisputeType ?? ""),
});
export async function disputesOf(cfg: MangopayConfig, payinId: string): Promise<MangopayDispute[]> {
  const list = (await call(cfg, "GET", `payins/${encodeURIComponent(payinId)}/disputes`)) as Obj[];
  return (Array.isArray(list) ? list : []).map(disputeOf);
}

// ── Moving money ──

export interface Movement {
  id: string;
  status: string;
  resultCode: string | null;
  message: string | null;
}
const movementOf = (r: Obj): Movement => ({
  id: String(r.Id),
  status: String(r.Status ?? ""),
  resultCode: r.ResultCode ?? null,
  message: r.ResultMessage ?? null,
});

/** From a buyer's wallet (a payer's: no authentication) to the organisation's; the fees go to the platform's fees wallet. */
export async function createTransfer(
  cfg: MangopayConfig,
  t: {
    authorId: string;
    fromWallet: string;
    toWallet: string;
    debitedCents: number;
    feesCents: number;
    currency: string;
    tag: string;
  },
): Promise<Movement> {
  return movementOf(
    await call(cfg, "POST", "transfers", {
      AuthorId: t.authorId,
      DebitedWalletId: t.fromWallet,
      CreditedWalletId: t.toWallet,
      DebitedFunds: money(t.debitedCents, t.currency),
      Fees: money(t.feesCents, t.currency),
      Tag: t.tag,
    }),
  );
}

/** From the organisation's wallet to its bank account (its recipient, authenticated when it was created: no authentication now). */
export async function createPayout(
  cfg: MangopayConfig,
  p: {
    authorId: string;
    walletId: string;
    recipientId: string;
    amountCents: number;
    currency: string;
    reference: string;
    tag: string;
  },
): Promise<Movement> {
  return movementOf(
    await call(cfg, "POST", "payouts/bankwire", {
      AuthorId: p.authorId,
      DebitedWalletId: p.walletId,
      RecipientId: p.recipientId,
      DebitedFunds: money(p.amountCents, p.currency),
      Fees: money(0, p.currency),
      BankWireRef: p.reference.slice(0, 12),
      Tag: p.tag,
    }),
  );
}

/** A lost chargeback made good from the buyer's wallet into the platform's repudiation wallet. */
export async function settlementTransfer(
  cfg: MangopayConfig,
  repudiationId: string,
  s: { authorId: string; amountCents: number; currency: string; tag: string },
): Promise<Movement> {
  return movementOf(
    await call(cfg, "POST", `repudiations/${encodeURIComponent(repudiationId)}/settlementtransfer`, {
      AuthorId: s.authorId,
      DebitedFunds: money(s.amountCents, s.currency),
      Fees: money(0, s.currency),
      Tag: s.tag,
    }),
  );
}

// ── Webhooks ──
