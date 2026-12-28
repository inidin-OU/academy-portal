/**
 * Adyen for Platforms in the marketplace (ADR 0205), over plain HTTPS like Academy's
 * other providers. Four APIs, three credentials: Checkout (payment links, refunds) with the
 * merchant account's key; Configuration and Transfers (account holders, balance accounts,
 * transfers) with the balance platform's key; Legal Entity Management (legal entities, hosted
 * onboarding) with its own key. Adyen signs its webhooks with HMAC: standard webhooks per item,
 * balance platform webhooks over the raw body in a header. Idempotency keys go with every create.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { unreadBody } from "../logging/ignored.js";

/** The platform's Adyen account: its merchant and balance platform, the three keys and the APIs' addresses. */
export interface AdyenConfig {
  live: boolean;
  merchantAccount: string;
  balancePlatform: string;
  liableBalanceAccount: string;
  checkoutKey: string;
  platformKey: string;
  lemKey: string;
  hmacKey: string | null;
  platformHmacKey: string | null;
  urls: AdyenUrls;
}
/** The addresses of the four Adyen APIs Academy uses. */
export interface AdyenUrls {
  checkout: string;
  bcl: string;
  btl: string;
  lem: string;
}

/** Adyen refused a request: its HTTP status, its text and Adyen's error code. */
export class AdyenError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string | null = null,
  ) {
    super(message);
  }
}

type Obj = Record<string, any>;

/** The APIs' addresses: Adyen's test or live hosts (live Checkout with the account's prefix), or a test double. */
export function adyenUrls(p: { live: boolean; livePrefix: string | null; override: string }): AdyenUrls {
  if (p.override)
    return {
      checkout: `${p.override}/checkout/v71`,
      bcl: `${p.override}/bcl/v2`,
      btl: `${p.override}/btl/v4`,
      lem: `${p.override}/lem/v3`,
    };
  return p.live
    ? {
        checkout: `https://${p.livePrefix}-checkout-live.adyenpayments.com/checkout/v71`,
        bcl: "https://balanceplatform-api-live.adyen.com/bcl/v2",
        btl: "https://balanceplatform-api-live.adyen.com/btl/v4",
        lem: "https://kyc-live.adyen.com/lem/v3",
      }
    : {
        checkout: "https://checkout-test.adyen.com/v71",
        bcl: "https://balanceplatform-api-test.adyen.com/bcl/v2",
        btl: "https://balanceplatform-api-test.adyen.com/btl/v4",
        lem: "https://kyc-test.adyen.com/lem/v3",
      };
}
/** The last four characters of a key, for showing which key is set. */
export const adyenKeyHint = (key: string) => `…${key.slice(-4)}`;
/** An amount as Adyen takes it: minor units and the currency in capitals. */
export const money = (cents: number, currency: string) => ({ value: cents, currency: currency.toUpperCase() });

/** What a request sends: its JSON body, and the idempotency key that goes with a create. */
interface Send {
  body?: unknown;
  idempotencyKey?: string;
}

async function call(
  base: string,
  key: string,
  method: "GET" | "POST" | "PATCH",
  path: string,
  { body, idempotencyKey }: Send = {},
): Promise<any> {
  const res = await fetch(`${base}/${path}`, {
    method,
    headers: {
      "x-api-key": key,
      ...(body ? { "content-type": "application/json" } : {}),
      ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const out = (await res.json().catch(unreadBody("payments.adyen", {}))) as Obj;
  if (!res.ok) {
    const detail = Array.isArray(out.invalidFields)
      ? `: ${out.invalidFields.map((f: Obj) => `${f.name} ${f.message}`).join("; ")}`
      : "";
    throw new AdyenError(
      res.status,
      `${String(out.detail ?? out.message ?? out.title ?? `Adyen answered ${res.status}`)}${detail}`.slice(0, 500),
      out.errorCode ?? null,
    );
  }
  return out;
}
/**
 * A merchant account on Checkout: the platform's (AdyenConfig), or an organisation's own merchant
 * account outside the marketplace (ADR 0273), with its own key and address.
 */
export interface AdyenCheckout {
  merchantAccount: string;
  checkoutKey: string;
  urls: { checkout: string };
}
const checkout = (c: AdyenCheckout, m: "GET" | "POST" | "PATCH", p: string, b?: unknown, k?: string) =>
  call(c.urls.checkout, c.checkoutKey, m, p, { body: b, idempotencyKey: k });

/**
 * Checks an organisation's own Checkout key before it is stored: it lists the merchant account's
 * payment methods. Returns what Adyen refused: the key, or the merchant account for that key.
 */
export async function checkMerchantAccount(c: AdyenCheckout): Promise<"key" | "merchant" | null> {
  try {
    await checkout(c, "POST", "paymentMethods", { merchantAccount: c.merchantAccount });
    return null;
  } catch (err) {
    if (err instanceof AdyenError && err.status === 401) return "key";
    if (err instanceof AdyenError && (err.status === 403 || err.status === 422)) return "merchant";
    throw err;
  }
}
const bcl = (c: AdyenConfig, m: "GET" | "POST" | "PATCH", p: string, b?: unknown, k?: string) =>
  call(c.urls.bcl, c.platformKey, m, p, { body: b, idempotencyKey: k });
const btl = (c: AdyenConfig, m: "GET" | "POST" | "PATCH", p: string, b?: unknown, k?: string) =>
  call(c.urls.btl, c.platformKey, m, p, { body: b, idempotencyKey: k });
const lem = (c: AdyenConfig, m: "GET" | "POST" | "PATCH", p: string, b?: unknown, k?: string) =>
  call(c.urls.lem, c.lemKey, m, p, { body: b, idempotencyKey: k });

// ── Organisations: legal entity, account holder, balance account, hosted onboarding ──

/** The organisation's data its legal entity at Adyen is made from. */
export interface Organisation {
  legalName: string;
  country: string;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  registrationNumber: string | null;
  vatNumber: string | null;
  reference: string;
}

/** The organisation as a legal entity at Adyen (once per reference); returns its id. */
export async function createLegalEntity(c: AdyenConfig, o: Organisation): Promise<string> {
  const r = await lem(
    c,
    "POST",
    "legalEntities",
    {
      type: "organization",
      reference: o.reference,
      organization: {
        legalName: o.legalName.slice(0, 120),
        registeredAddress: {
          country: o.country,
          ...(o.street ? { street: o.street } : {}),
          ...(o.postalCode ? { postalCode: o.postalCode } : {}),
          ...(o.city ? { city: o.city } : {}),
        },
        ...(o.registrationNumber ? { registrationNumber: o.registrationNumber } : {}),
        ...(o.vatNumber ? { vatNumber: o.vatNumber } : {}),
      },
    },
    `le-${o.reference}`,
  );
  return String(r.id);
}

/** The account holder for the organisation's legal entity (once per reference); returns its id. */
export async function createAccountHolder(
  c: AdyenConfig,
  p: { legalEntityId: string; reference: string; description: string },
): Promise<string> {
  const r = await bcl(
    c,
    "POST",
    "accountHolders",
    {
      legalEntityId: p.legalEntityId,
      balancePlatform: c.balancePlatform,
      reference: p.reference,
      description: p.description.slice(0, 300),
    },
    `ah-${p.reference}`,
  );
  return String(r.id);
}

/** The organisation's balance account in a currency (once per reference); returns its id. */
export async function createBalanceAccount(
  c: AdyenConfig,
  p: { accountHolderId: string; currency: string; reference: string; description: string },
): Promise<string> {
  const r = await bcl(
    c,
    "POST",
    "balanceAccounts",
    {
      accountHolderId: p.accountHolderId,
      defaultCurrencyCode: p.currency.toUpperCase(),
      reference: p.reference,
      description: p.description.slice(0, 300),
    },
    `ba-${p.reference}`,
  );
  return String(r.id);
}

/** A link to Adyen's hosted onboarding for the organisation; short-lived, so made afresh for each visit. */
export async function onboardingLink(
  c: AdyenConfig,
  legalEntityId: string,
  p: { redirectUrl: string; locale: string | null },
): Promise<string> {
  const locale = { de: "de-DE", en: "en-US", es: "es-ES", fr: "fr-FR", it: "it-IT" }[p.locale?.slice(0, 2) ?? ""];
  const r = await lem(c, "POST", `legalEntities/${encodeURIComponent(legalEntityId)}/onboardingLinks`, {
    redirectUrl: p.redirectUrl,
    ...(locale ? { locale } : {}),
  });
  if (typeof r.url !== "string") throw new AdyenError(502, "Adyen returned no onboarding link");
  return r.url;
}

/** What Academy needs from an account holder: its state, whether split payments reach it, and the bank account payouts go to. */
export interface AdyenAccountStatus {
  accountHolder: string;
  /** receiveFromPlatformPayments: split payments reach its balance account. */
  payments: boolean;
  /** sendToTransferInstrument with a verified bank account: payouts reach its bank. */
  payouts: boolean;
  transferInstrumentId: string | null;
  /** Adyen's verification of the payout capability: pending, valid, invalid, rejected. */
  verification: string | null;
  /** What Adyen still asks for, by its own messages. */
  problems: string[];
  checkedAt: string;
}
const usable = (cap: Obj | undefined) =>
  !!cap &&
  String(cap.allowed) === "true" &&
  String(cap.enabled ?? "true") === "true" &&
  cap.verificationStatus === "valid";

/** What an account holder's capabilities say: whether it can take payments and be paid out. */
export function statusOf(holder: Obj): AdyenAccountStatus {
  const caps = (holder.capabilities ?? {}) as Obj;
  const send = caps.sendToTransferInstrument as Obj | undefined;
  const instrument = ((send?.transferInstruments ?? []) as Obj[]).find((t) => usable(t)) ?? null;
  const problems = Object.values(caps).flatMap((cap: any) =>
    ((cap?.problems ?? []) as Obj[]).flatMap((p) =>
      ((p.verificationErrors ?? []) as Obj[]).map((e) => String(e.message ?? e.code)),
    ),
  );
  return {
    accountHolder: String(holder.status ?? "active"),
    payments: holder.status !== "closed" && usable(caps.receiveFromPlatformPayments),
    payouts: holder.status === "active" && usable(send) && !!instrument,
    transferInstrumentId: instrument ? String(instrument.id) : null,
    verification: send?.verificationStatus ?? null,
    problems: [...new Set(problems)].slice(0, 10),
    checkedAt: new Date().toISOString(),
  };
}
/** Reads an account holder back from Adyen. */
export const getAccountHolder = (c: AdyenConfig, id: string): Promise<Obj> =>
  bcl(c, "GET", `accountHolders/${encodeURIComponent(id)}`);

// ── Payments ──

/** One part of a payment's split between the organisation's and the platform's balance accounts. */
export interface Split {
  type: "BalanceAccount" | "Commission" | "PaymentFee";
  account?: string;
  amount?: { value: number; currency: string };
  reference: string;
  description?: string;
}

/** Klarna's payment method types at Adyen: pay later, pay now, pay over time, and for businesses. */
export const KLARNA_TYPES = ["klarna", "klarna_paynow", "klarna_account", "klarna_b2b"];

/** A payment link (Adyen's hosted payment page): with agency split at once between the organisation and the platform. */
export async function createPaymentLink(
  c: AdyenCheckout,
  p: {
    orderId: string;
    tenantId: string;
    amountCents: number;
    currency: string;
    description: string;
    returnUrl: string;
    email: string;
    locale: string | null;
    splits?: Split[];
    chargebacks?: { behavior: "deductFromOneBalanceAccount"; targetAccount: string; costAllocationAccount: string };
    /** Klarna on the page: it needs the order's line, which the link then carries; else Adyen hides it. */
    klarna?: boolean;
  },
): Promise<{ id: string; url: string }> {
  const locale = { de: "de-DE", en: "en-GB", es: "es-ES", fr: "fr-FR", it: "it-IT" }[p.locale?.slice(0, 2) ?? ""];
  const r = await checkout(
    c,
    "POST",
    "paymentLinks",
    {
      merchantAccount: c.merchantAccount,
      reference: p.orderId,
      amount: money(p.amountCents, p.currency),
      description: p.description.slice(0, 280),
      returnUrl: p.returnUrl,
      shopperEmail: p.email,
      ...(locale ? { shopperLocale: locale } : {}),
      metadata: { academy_order: p.orderId, academy_tenant: p.tenantId },
      ...(p.splits ? { splits: p.splits } : {}),
      ...(p.chargebacks ? { platformChargebackLogic: p.chargebacks } : {}),
      ...(p.klarna
        ? {
            lineItems: [
              {
                id: p.orderId,
                description: p.description.slice(0, 280),
                quantity: 1,
                amountIncludingTax: p.amountCents,
              },
            ],
          }
        : { blockedPaymentMethods: KLARNA_TYPES }),
    },
    `order-${p.orderId}`,
  );
  if (typeof r.url !== "string") throw new AdyenError(502, "Adyen returned no payment link");
  return { id: String(r.id), url: r.url };
}

// ── Moving money ──

/** A transfer as Adyen answered it: its id, its status and why it failed. */
export interface AdyenTransfer {
  id: string;
  status: string;
  reason: string | null;
}
const transferOf = (r: Obj): AdyenTransfer => ({
  id: String(r.id),
  status: String(r.status ?? "received"),
  reason: r.reason ?? null,
});

/** From the platform's balance account to the organisation's (the share of resale sales). */
export async function internalTransfer(
  c: AdyenConfig,
  p: { to: string; amountCents: number; currency: string; reference: string; description: string },
): Promise<AdyenTransfer> {
  return transferOf(
    await btl(
      c,
      "POST",
      "transfers",
      {
        amount: money(p.amountCents, p.currency),
        balanceAccountId: c.liableBalanceAccount,
        counterparty: { balanceAccountId: p.to },
        category: "internal",
        reference: p.reference.slice(0, 80),
        description: p.description.slice(0, 140),
      },
      p.reference,
    ),
  );
}

/** From the organisation's balance account to its verified bank account. */
export async function bankPayout(
  c: AdyenConfig,
  p: {
    from: string;
    transferInstrumentId: string;
    amountCents: number;
    currency: string;
    reference: string;
    description: string;
  },
): Promise<AdyenTransfer> {
  return transferOf(
    await btl(
      c,
      "POST",
      "transfers",
      {
        amount: money(p.amountCents, p.currency),
        balanceAccountId: p.from,
        counterparty: { transferInstrumentId: p.transferInstrumentId },
        category: "bank",
        priority: "regular",
        reference: p.reference.slice(0, 80),
        referenceForBeneficiary: p.description.replace(/[^A-Za-z0-9]/g, "").slice(0, 35),
        description: p.description.slice(0, 140),
      },
      p.reference,
    ),
  );
}

// ── Webhooks ──

/** A standard webhook item's signature: fixed fields joined by colons, HMAC-SHA256 with the hex key, Base64. */
export function itemSignature(item: Obj, hexKey: string): string {
  const payload = [
    item.pspReference ?? "",
    item.originalReference ?? "",
    item.merchantAccountCode ?? "",
    item.merchantReference ?? "",
    item.amount?.value ?? "",
    item.amount?.currency ?? "",
    item.eventCode ?? "",
    item.success ?? "",
  ].join(":");
  return createHmac("sha256", Buffer.from(hexKey, "hex")).update(payload, "utf8").digest("base64");
}
/** A balance platform webhook's signature: HMAC-SHA256 over the raw body with the hex key, Base64. */
export const bodySignature = (raw: string, hexKey: string) =>
  createHmac("sha256", Buffer.from(hexKey, "hex")).update(raw, "utf8").digest("base64");

/** Compares a signature given in a webhook with the expected one in constant time. */
export function sameSignature(given: unknown, expected: string): boolean {
  if (typeof given !== "string") return false;
  const a = Buffer.from(given),
    b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
