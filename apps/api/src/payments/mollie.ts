/**
 * Mollie for the marketplace (ADR 0205), over plain HTTPS like Academy's Stripe code.
 * The platform's API key takes the payments the platform sells itself (resale) and routes the
 * organisations' shares later (delayed routing). Organisations connect their own Mollie account
 * through Mollie Connect (OAuth): with agency the payment is taken on their account with an
 * application fee for the platform. Mollie's webhooks carry only an id; Academy reads the object
 * back with its own credentials, so a forged call changes nothing.
 */

import type { KlarnaPayer } from "@academy/contracts";

import { MOLLIE_SCOPES, centsOf, toAmount, type MollieObject as Obj } from "./mollie-terms.js";
import { unreadBody } from "../logging/ignored.js";
export {
  buyerOfPayment,
  SUBSCRIPTION_SCOPES,
  MOLLIE_SCOPES,
  allowsSubscriptions,
  isTestKey,
  mollieKeyHint,
  toAmount,
  centsOf,
} from "./mollie-terms.js";

/** The platform's Mollie account: its API key and Connect app, and Mollie's addresses. */
export interface MollieConfig {
  apiKey: string;
  /** The OAuth app that connects organisations' accounts (Mollie Connect); null until entered. */
  clientId: string | null;
  clientSecret: string | null;
  testmode: boolean;
  organizationId: string | null;
  apiUrl: string;
  oauthUrl: string;
}

/** Mollie refused a request: its HTTP status and its text. */
export class MollieError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Api = Pick<MollieConfig, "apiUrl">;

/** What a request sends: its JSON body, and the idempotency key that goes with a create. */
interface Send {
  body?: unknown;
  idempotencyKey?: string;
}

async function call(
  cfg: Api,
  token: string,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  { body, idempotencyKey }: Send = {},
): Promise<Obj> {
  const res = await fetch(`${cfg.apiUrl}/v2/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { "content-type": "application/json" } : {}),
      ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const out = (await res.json().catch(unreadBody("payments.mollie", {}))) as Obj;
  if (!res.ok) throw new MollieError(res.status, String(out.detail ?? out.title ?? `Mollie answered ${res.status}`));
  return out;
}
/** OAuth tokens act on an organisation's account in live mode unless test mode is asked for. */
const withMode = (path: string, testmode: boolean) =>
  testmode ? `${path}${path.includes("?") ? "&" : "?"}testmode=true` : path;
const LOCALES: Record<string, string> = { de: "de_DE", en: "en_US", fr: "fr_FR", es: "es_ES", it: "it_IT" };

/** The organisation a credential belongs to (the platform's API key, or an organisation's access token). */
export async function currentOrganization(cfg: Api, token: string): Promise<{ id: string; name: string | null }> {
  const o = await call(cfg, token, "GET", "organizations/me");
  return { id: String(o.id), name: typeof o.name === "string" ? o.name : null };
}

/** Where to send an organisation's admin to connect its Mollie account (Mollie's hosted consent screen). */
export function authorizeUrl(
  cfg: Pick<MollieConfig, "oauthUrl" | "clientId">,
  p: { state: string; redirectUri: string; locale?: string | null },
): string {
  const q = new URLSearchParams({
    client_id: cfg.clientId ?? "",
    redirect_uri: p.redirectUri,
    state: p.state,
    scope: MOLLIE_SCOPES.join(" "),
    response_type: "code",
    approval_prompt: "auto",
  });
  const locale = LOCALES[p.locale?.slice(0, 2) ?? ""];
  if (locale) q.set("locale", locale);
  return `${cfg.oauthUrl}/oauth2/authorize?${q}`;
}

/** The tokens Mollie's OAuth gives for an organisation's account. */
export interface MollieTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  /** The scopes Mollie granted, space-separated. */ scope: string | null;
}

/** Exchanges the code Mollie returned (it lasts 30 seconds), or renews an access token (they last an hour). */
export async function tokens(
  cfg: Pick<MollieConfig, "apiUrl" | "clientId" | "clientSecret">,
  grant: { code: string; redirectUri: string } | { refreshToken: string },
): Promise<MollieTokens> {
  const form: Record<string, string> =
    "code" in grant
      ? { grant_type: "authorization_code", code: grant.code, redirect_uri: grant.redirectUri }
      : { grant_type: "refresh_token", refresh_token: grant.refreshToken };
  const res = await fetch(`${cfg.apiUrl}/oauth2/tokens`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(20_000),
  });
  const out = (await res.json().catch(unreadBody("payments.mollie", {}))) as Obj;
  if (!res.ok || typeof out.access_token !== "string")
    throw new MollieError(res.status, String(out.error_description ?? out.error ?? `Mollie answered ${res.status}`));
  return {
    accessToken: out.access_token,
    refreshToken:
      typeof out.refresh_token === "string" ? out.refresh_token : "refreshToken" in grant ? grant.refreshToken : "",
    expiresIn: Number(out.expires_in ?? 3600),
    scope: typeof out.scope === "string" ? out.scope : null,
  };
}

/** An organisation's Mollie account as far as selling depends on it. */
export interface MollieStatus {
  /** Mollie's onboarding state: needs-data, in-review or completed. */
  onboarding: string;
  /** The account takes payments, and Mollie settles its balance to its bank account. */
  payments: boolean;
  settlements: boolean;
  checkedAt: string;
}

/** Reads the account's onboarding at Mollie: its state, payments and settlements. */
export async function onboardingStatus(cfg: Api, token: string): Promise<MollieStatus> {
  const o = await call(cfg, token, "GET", "onboarding/me");
  return {
    onboarding: String(o.status ?? "needs-data"),
    payments: o.canReceivePayments === true,
    settlements: o.canReceiveSettlements === true,
    checkedAt: new Date().toISOString(),
  };
}

/** The organisation's website profile payments are taken on (an access token must name one). */
export async function firstProfile(cfg: Api, token: string): Promise<string | null> {
  const list = await call(cfg, token, "GET", "profiles?limit=50");
  const profiles = (list._embedded?.profiles ?? []) as { id: string; status?: string }[];
  return (profiles.find((p) => p.status === "verified") ?? profiles.find((p) => p.status !== "blocked"))?.id ?? null;
}

/** What a Mollie payment is made from. */
export interface CreatePayment {
  amountCents: number;
  currency: string;
  description: string;
  redirectUrl: string;
  cancelUrl: string;
  webhookUrl: string;
  orderId: string;
  tenantId: string;
  locale: string | null;
  /** With an organisation's access token (agency): its profile, test mode, and the platform's fee. */
  profileId?: string;
  testmode?: boolean;
  applicationFeeCents?: number;
  /** Paid with Klarna: Mollie takes it only with the order's line and the payer's name and billing address. */
  klarna?: KlarnaPayer & { email: string };
  /** A course purchase (ADR 0270): its customer, `first` for the payment that gives a subscription's mandate, its own metadata and key. */
  customerId?: string;
  sequenceType?: "oneoff" | "first";
  metadata?: Record<string, string>;
  idempotencyKey?: string;
}

/** A payment on Mollie's hosted checkout; returns its id and where to send the buyer. Once per order (idempotency key). */
export async function createPayment(
  cfg: Api,
  token: string,
  p: CreatePayment,
): Promise<{ id: string; checkoutUrl: string }> {
  const locale = LOCALES[p.locale?.slice(0, 2) ?? ""];
  const payment = await call(cfg, token, "POST", "payments", {
    body: {
      amount: toAmount(p.amountCents, p.currency),
      description: p.description.slice(0, 255),
      redirectUrl: p.redirectUrl,
      cancelUrl: p.cancelUrl,
      webhookUrl: p.webhookUrl,
      metadata: p.metadata ?? { academy_order: p.orderId, academy_tenant: p.tenantId },
      ...(p.customerId ? { customerId: p.customerId } : {}),
      ...(p.sequenceType ? { sequenceType: p.sequenceType } : {}),
      ...(locale ? { locale } : {}),
      ...(p.profileId ? { profileId: p.profileId } : {}),
      ...(p.testmode ? { testmode: true } : {}),
      ...(p.applicationFeeCents
        ? {
            applicationFee: {
              amount: toAmount(p.applicationFeeCents, p.currency),
              description: `Academy ${p.orderId.slice(0, 8)}`,
            },
          }
        : {}),
      ...(p.klarna
        ? {
            method: "klarna",
            lines: [
              {
                type: "digital",
                description: p.description.slice(0, 255),
                quantity: 1,
                unitPrice: toAmount(p.amountCents, p.currency),
                totalAmount: toAmount(p.amountCents, p.currency),
              },
            ],
            billingAddress: {
              givenName: p.klarna.givenName,
              familyName: p.klarna.familyName,
              email: p.klarna.email,
              streetAndNumber: p.klarna.line1,
              ...(p.klarna.line2 ? { streetAdditional: p.klarna.line2 } : {}),
              postalCode: p.klarna.postalCode,
              city: p.klarna.city,
              country: p.klarna.country,
            },
          }
        : {}),
    },
    idempotencyKey: p.idempotencyKey ?? `order-${p.orderId}`,
  });
  const checkout = payment._links?.checkout?.href;
  if (typeof checkout !== "string") throw new MollieError(502, "Mollie returned no checkout link");
  return { id: String(payment.id), checkoutUrl: checkout };
}

/** Closes the payment on the organisation's account and returns Mollie's resulting payment. */
export const cancelPayment = (cfg: Api, token: string, id: string, testmode: boolean) =>
  call(cfg, token, "DELETE", `payments/${encodeURIComponent(id)}`, { body: testmode ? { testmode: true } : undefined });

/** Reads a payment back from Mollie. */
export const getPayment = (cfg: Api, token: string, id: string, testmode = false) =>
  call(cfg, token, "GET", withMode(`payments/${encodeURIComponent(id)}`, testmode));

// ── Course subscriptions on an organisation's own account (ADR 0270) ──

/** The buyer as a customer of the organisation's Mollie account: the first payment's mandate belongs to it. Once per purchase. */
export async function createCustomer(
  cfg: Api,
  token: string,
  c: { name: string | null; email: string; locale: string | null; metadata: Record<string, string>; testmode: boolean },
  idempotencyKey: string,
): Promise<string> {
  const locale = LOCALES[c.locale?.slice(0, 2) ?? ""];
  const customer = await call(cfg, token, "POST", "customers", {
    body: {
      ...(c.name ? { name: c.name.slice(0, 255) } : {}),
      email: c.email,
      metadata: c.metadata,
      ...(locale ? { locale } : {}),
      ...(c.testmode ? { testmode: true } : {}),
    },
    idempotencyKey,
  });
  return String(customer.id);
}

const subscriptionPath = (customerId: string, subscriptionId?: string) =>
  `customers/${encodeURIComponent(customerId)}/subscriptions${subscriptionId ? `/${encodeURIComponent(subscriptionId)}` : ""}`;

/** What a course subscription at Mollie is made from (ADR 0270). */
export interface CreateSubscription {
  customerId: string;
  mandateId: string;
  amountCents: number;
  currency: string;
  /** Mollie's interval: "1 month" or "12 months". */
  interval: string;
  /** The day of the first charge (YYYY-MM-DD); then every interval. */
  startDate: string;
  description: string;
  webhookUrl: string;
  metadata: Record<string, string>;
  profileId: string;
  testmode: boolean;
}

/** A subscription on the mandate of a paid first payment. Once per purchase (idempotency key). */
export async function createSubscription(
  cfg: Api,
  token: string,
  s: CreateSubscription,
  idempotencyKey: string,
): Promise<Obj> {
  return call(cfg, token, "POST", subscriptionPath(s.customerId), {
    body: {
      amount: toAmount(s.amountCents, s.currency),
      interval: s.interval,
      startDate: s.startDate,
      description: s.description.slice(0, 255),
      webhookUrl: s.webhookUrl,
      mandateId: s.mandateId,
      metadata: s.metadata,
      profileId: s.profileId,
      ...(s.testmode ? { testmode: true } : {}),
    },
    idempotencyKey,
  });
}

/** The metadata entry a subscription made for a purchase carries: its key and value. */
export interface SubscriptionMark {
  key: string;
  value: string;
}

/** The customer's subscription made for a purchase, found by its metadata (after an uncertain creation). */
export async function findSubscription(
  cfg: Api,
  token: string,
  customerId: string,
  { key, value }: SubscriptionMark,
  testmode = false,
): Promise<Obj | null> {
  const list = await call(cfg, token, "GET", withMode(`${subscriptionPath(customerId)}?limit=250`, testmode));
  return ((list._embedded?.subscriptions ?? []) as Obj[]).find((s) => s.metadata?.[key] === value) ?? null;
}

/** Reads a customer's subscription back from Mollie. */
export const getSubscription = (
  cfg: Api,
  token: string,
  customerId: string,
  subscriptionId: string,
  testmode = false,
) => call(cfg, token, "GET", withMode(subscriptionPath(customerId, subscriptionId), testmode));

/** A customer's subscription at Mollie: the customer's id and the subscription's. */
export interface SubscriptionRef {
  customerId: string;
  subscriptionId: string;
}

/** A new amount for the subscription's next payments (a voucher's months, then the price again). */
export async function updateSubscriptionAmount(
  cfg: Api,
  token: string,
  { customerId, subscriptionId }: SubscriptionRef,
  amount: { cents: number; currency: string },
  testmode = false,
): Promise<Obj> {
  return call(cfg, token, "PATCH", subscriptionPath(customerId, subscriptionId), {
    body: {
      amount: toAmount(amount.cents, amount.currency),
      ...(testmode ? { testmode: true } : {}),
    },
  });
}

/** Ends the subscription: Mollie charges nothing more. What was paid stays paid. */
export const cancelSubscription = (
  cfg: Api,
  token: string,
  customerId: string,
  subscriptionId: string,
  testmode = false,
) => call(cfg, token, "DELETE", withMode(subscriptionPath(customerId, subscriptionId), testmode));

/** All attempts on the subscription, oldest first, including earlier pages needed for counting paid periods. */
export async function subscriptionPayments(
  cfg: Api,
  token: string,
  customerId: string,
  subscriptionId: string,
  testmode = false,
): Promise<Obj[]> {
  const path = `${subscriptionPath(customerId, subscriptionId)}/payments?limit=250`;
  const payments = new Map<string, Obj>();
  const cursors = new Set<string>();
  let from = "";
  do {
    const page = await call(
      cfg,
      token,
      "GET",
      withMode(path + (from ? `&from=${encodeURIComponent(from)}` : ""), testmode),
    );
    for (const payment of page._embedded?.payments ?? []) payments.set(payment.id, payment);
    const next = page._links?.next?.href;
    if (!next) break;
    from = new URL(next, cfg.apiUrl).searchParams.get("from") ?? "";
    if (!from || cursors.has(from)) throw new MollieError(502, "invalid subscription payment cursor");
    cursors.add(from);
  } while (from);
  return [...payments.values()].sort(
    (a, b) =>
      String(a.createdAt ?? "").localeCompare(String(b.createdAt ?? "")) || String(a.id).localeCompare(String(b.id)),
  );
}

/** A chargeback of a payment: its id, amount, and whether it was reversed. */
export interface MollieChargeback {
  id: string;
  amountCents: number;
  reversed: boolean;
}
/** The chargebacks of a payment, as Mollie lists them. */
export async function chargebacksOf(
  cfg: Api,
  token: string,
  paymentId: string,
  testmode = false,
): Promise<MollieChargeback[]> {
  const list = await call(
    cfg,
    token,
    "GET",
    withMode(`payments/${encodeURIComponent(paymentId)}/chargebacks`, testmode),
  );
  return ((list._embedded?.chargebacks ?? []) as Obj[]).map((c) => ({
    id: String(c.id),
    amountCents: centsOf(c.amount),
    reversed: !!c.reversedAt,
  }));
}

/**
 * The most Mollie lets a platform take as application fee on a payment through the Payments API:
 * the amount less €0.35 and 6 % (a buy-rate agreement may allow more).
 */
export const maxApplicationFee = (amountCents: number) => Math.max(0, amountCents - 35 - Math.ceil(amountCents * 0.06));

/** Routes part of a payment taken on the platform's account to an organisation's account (delayed routing; EUR only). */
export async function createRoute(
  cfg: Api,
  token: string,
  r: {
    paymentId: string;
    amountCents: number;
    currency: string;
    organizationId: string;
    description: string;
    testmode?: boolean;
  },
  idempotencyKey: string,
): Promise<string> {
  const route = await call(cfg, token, "POST", `payments/${encodeURIComponent(r.paymentId)}/routes`, {
    body: {
      amount: toAmount(r.amountCents, r.currency),
      destination: { type: "organization", organizationId: r.organizationId },
      description: r.description.slice(0, 255),
      ...(r.testmode ? { testmode: true } : {}),
    },
    idempotencyKey,
  });
  return String(route.id);
}

/** Withdraws the platform's access to an organisation's account (Mollie revokes every token of that authorisation). */
export async function revokeToken(
  cfg: Pick<MollieConfig, "apiUrl" | "clientId" | "clientSecret">,
  refreshToken: string,
): Promise<void> {
  await fetch(`${cfg.apiUrl}/oauth2/tokens`, {
    method: "DELETE",
    headers: {
      authorization: `Basic ${Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ token_type_hint: "refresh_token", token: refreshToken }).toString(),
    signal: AbortSignal.timeout(20_000),
  });
}
