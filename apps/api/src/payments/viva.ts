/**
 * Viva.com in the marketplace (ADR 0205), over plain HTTPS like Academy's other
 * providers. Two programmes with their own credentials: the marketplace (the platform's account
 * takes resale payments, transfers go to the organisations' connected accounts) and the ISV
 * programme (organisations are merchants, the platform withholds an ISV fee on their payments).
 * OAuth tokens (client credentials) for the newer APIs; Basic auth on the older host for the
 * webhook key and, with the reseller's key, payment sources. Viva doesn't sign its webhooks: every
 * transaction is read back before it is booked. Payment order codes are 16-digit numbers, beyond
 * JavaScript's safe integers: they are read from the raw answer and kept as text.
 */
import { unreadBody } from "../logging/ignored.js";

export interface VivaMarketplace {
  merchantId: string;
  apiKey: string;
  clientId: string;
  clientSecret: string;
  sourceCode: string;
}
export interface VivaIsv {
  clientId: string;
  clientSecret: string;
  resellerId: string;
  resellerKey: string;
}
export interface VivaConfig {
  live: boolean;
  partnerName: string;
  logoUrl: string;
  marketplace: VivaMarketplace | null;
  isv: VivaIsv | null;
  urls: VivaUrls;
}
/** accounts: OAuth tokens; api: the newer APIs; legacy: the older (Basic auth) APIs and the checkout page. */
export interface VivaUrls {
  accounts: string;
  api: string;
  legacy: string;
}

export class VivaError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Obj = Record<string, any>;

/** Viva's demo or live hosts, or one host for a test double. */
export function vivaUrls(p: { live: boolean; override: string }): VivaUrls {
  if (p.override) return { accounts: p.override, api: p.override, legacy: p.override };
  return p.live
    ? {
        accounts: "https://accounts.vivapayments.com",
        api: "https://api.vivapayments.com",
        legacy: "https://www.vivapayments.com",
      }
    : {
        accounts: "https://demo-accounts.vivapayments.com",
        api: "https://demo-api.vivapayments.com",
        legacy: "https://demo.vivapayments.com",
      };
}
export const vivaKeyHint = (key: string) => `…${key.slice(-4)}`;
/** Euros as ISO 4217's number, as Viva takes currencies. */
export const EURO = "978";
export const checkoutUrl = (c: { urls: VivaUrls }, orderCode: string) =>
  `${c.urls.legacy}/web/checkout?ref=${encodeURIComponent(orderCode)}`;

/** A number field read from the raw JSON, so a 16-digit order code keeps its digits. */
export function rawNumber(raw: string, field: string): string | null {
  const m = raw.match(new RegExp(`"${field}"\\s*:\\s*"?(\\d+)"?`, "i"));
  return m ? m[1]! : null;
}

const tokens = new Map<string, { token: string; until: number }>();

/** An OAuth token for one pair of credentials, kept until shortly before it expires. */
async function token(c: { urls: VivaUrls }, id: string, secret: string): Promise<string> {
  const key = `${c.urls.accounts}|${id}|${secret}`;
  const kept = tokens.get(key);
  if (kept && kept.until > Date.now()) return kept.token;
  const res = await fetch(`${c.urls.accounts}/connect/token`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(20_000),
  });
  const out = (await res.json().catch(unreadBody("payments.viva", {}))) as Obj;
  if (!res.ok || typeof out.access_token !== "string")
    throw new VivaError(
      res.status === 200 ? 502 : res.status,
      String(out.error_description ?? out.error ?? `Viva answered ${res.status}`).slice(0, 300),
    );
  tokens.set(key, { token: out.access_token, until: Date.now() + (Number(out.expires_in ?? 3600) - 120) * 1000 });
  return out.access_token;
}

async function send(
  url: string,
  authorization: string,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  body?: unknown,
): Promise<{ raw: string; json: Obj }> {
  const res = await fetch(url, {
    method,
    headers: { authorization, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const raw = await res.text();
  let json: Obj = {};
  try {
    json = raw ? (JSON.parse(raw) as Obj) : {};
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const message = Array.isArray(json)
      ? json.join("; ")
      : String(json.Message ?? json.message ?? json.title ?? `Viva answered ${res.status}`);
    throw new VivaError(res.status, message.slice(0, 500));
  }
  return { raw, json };
}

const market = (c: VivaConfig) => {
  if (!c.marketplace) throw new VivaError(409, "the platform's Viva marketplace account isn't set up");
  return c.marketplace;
};
const isv = (c: VivaConfig) => {
  if (!c.isv) throw new VivaError(409, "the platform's Viva ISV account isn't set up");
  return c.isv;
};
/** The newer APIs with the marketplace's (platform) or the ISV's token. */
async function api(
  c: VivaConfig,
  as: "marketplace" | "isv",
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
) {
  const cred = as === "marketplace" ? market(c) : isv(c);
  return send(`${c.urls.api}/${path}`, `Bearer ${await token(c, cred.clientId, cred.clientSecret)}`, method, body);
}
const basic = (user: string, password: string) => `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;

/**
 * Checks the credentials before they are stored: each pair of OAuth credentials gets a token, the
 * marketplace's API key reads the webhook key. Returns what Viva refused.
 */
export async function checkCredentials(
  c: VivaConfig,
): Promise<"marketplace_client" | "marketplace_key" | "isv_client" | null> {
  const refused = (err: unknown) =>
    err instanceof VivaError && (err.status === 400 || err.status === 401 || err.status === 403);
  if (c.marketplace) {
    try {
      await token(c, c.marketplace.clientId, c.marketplace.clientSecret);
    } catch (err) {
      if (refused(err)) return "marketplace_client";
      throw err;
    }
    try {
      await webhookKey(c, "marketplace");
    } catch (err) {
      if (refused(err)) return "marketplace_key";
      throw err;
    }
  }
  if (c.isv) {
    try {
      await token(c, c.isv.clientId, c.isv.clientSecret);
    } catch (err) {
      if (refused(err)) return "isv_client";
      throw err;
    }
  }
  return null;
}

/** The key Viva asks for when it checks a webhook address: the marketplace account's, or the ISV's. */
export async function webhookKey(c: VivaConfig, as: "marketplace" | "isv"): Promise<string> {
  const { json } =
    as === "marketplace"
      ? await send(`${c.urls.legacy}/api/messages/config/token`, basic(market(c).merchantId, market(c).apiKey), "GET")
      : await api(c, "isv", "GET", "isv/v1/webhooks/token");
  const key = json.Key ?? json.key;
  if (typeof key !== "string") throw new VivaError(502, "Viva returned no webhook key");
  return key;
}

// ── Organisations: connected accounts (marketplace) and merchants (ISV) ──

export interface VivaInvitation {
  accountId: string;
  redirectUrl: string;
}
const invitationOf = (r: Obj): VivaInvitation => {
  if (typeof r.accountId !== "string" || typeof r.invitation?.redirectUrl !== "string")
    throw new VivaError(502, "Viva returned no invitation");
  return { accountId: r.accountId, redirectUrl: r.invitation.redirectUrl };
};

/** A connected account of the platform's marketplace, prefilled from the seller data; payouts daily to the seller's IBAN where it is known. */
export async function createConnectedAccount(
  c: VivaConfig,
  p: {
    email: string;
    returnUrl: string;
    legalName: string | null;
    taxNumber: string | null;
    address: { street: string | null; city: string | null; postCode: string | null; countryCode: string | null } | null;
    iban: string | null;
  },
): Promise<VivaInvitation> {
  const address =
    p.address && Object.values(p.address).some(Boolean)
      ? Object.fromEntries(Object.entries(p.address).filter(([, v]) => v))
      : null;
  const { json } = await api(c, "marketplace", "POST", "platforms/v1/accounts", {
    email: p.email,
    returnUrl: p.returnUrl,
    branding: { partnerName: c.partnerName, logoUrl: c.logoUrl },
    ...(p.legalName ? { legalName: p.legalName.slice(0, 200) } : {}),
    ...(p.taxNumber ? { taxNumber: p.taxNumber } : {}),
    ...(address ? { address } : {}),
    ...(p.iban && p.legalName
      ? {
          payouts: {
            interval: 1,
            bankAccount: { iban: p.iban.replace(/\s/g, ""), beneficiaryName: p.legalName.slice(0, 100) },
          },
        }
      : {}),
  });
  return invitationOf(json);
}

/** A merchant of the platform's ISV account: Viva's invitation does all the rest. */
export async function createIsvAccount(
  c: VivaConfig,
  p: { email: string; returnUrl: string },
): Promise<VivaInvitation> {
  const { json } = await api(c, "isv", "POST", "isv/v1/accounts", {
    email: p.email,
    returnUrl: p.returnUrl,
    branding: { partnerName: c.partnerName, logoUrl: c.logoUrl },
  });
  return invitationOf(json);
}

export interface VivaAccountStatus {
  verified: boolean;
  acquiringEnabled: boolean;
  merchantId: string | null;
  checkedAt: string;
}
export async function accountStatus(
  c: VivaConfig,
  kind: "marketplace" | "isv",
  accountId: string,
): Promise<VivaAccountStatus> {
  const { json } = await api(
    c,
    kind,
    "GET",
    kind === "marketplace"
      ? `platforms/v1/accounts/${encodeURIComponent(accountId)}`
      : `isv/v1/accounts/${encodeURIComponent(accountId)}`,
  );
  return {
    verified: json.verified === true,
    acquiringEnabled: json.acquiringEnabled === true,
    merchantId: json.merchantId ? String(json.merchantId) : null,
    checkedAt: new Date().toISOString(),
  };
}

/**
 * A payment source in an ISV merchant's account whose return addresses point at Academy: Viva
 * sends the buyer there after paying. One that exists already (409) is fine.
 */
export async function createIsvSource(
  c: VivaConfig,
  p: { merchantId: string; sourceCode: string; domain: string; pathSuccess: string; pathFail: string },
): Promise<void> {
  const r = isv(c);
  try {
    await send(`${c.urls.legacy}/api/sources`, basic(`${r.resellerId}:${p.merchantId}`, r.resellerKey), "POST", {
      name: "Academy",
      sourceCode: p.sourceCode,
      domain: p.domain,
      isSecure: true,
      pathSuccess: p.pathSuccess,
      pathFail: p.pathFail,
    });
  } catch (err) {
    if (!(err instanceof VivaError && err.status === 409)) throw err;
  }
}

// ── Payments ──

/** `klarna`: Klarna on Smart Checkout, which Viva offers only with the order's lines. */
interface OrderInput {
  amountCents: number;
  title: string;
  orderId: string;
  email: string;
  locale: string | null;
  klarna?: boolean;
}
const orderBody = (p: OrderInput, sourceCode: string) => {
  const lang = { de: "de-DE", en: "en-GB", es: "es-ES", fr: "fr-FR", it: "it-IT", et: "et-EE" }[
    p.locale?.slice(0, 2) ?? ""
  ];
  return {
    amount: p.amountCents,
    currencyCode: EURO,
    customerTrns: p.title.slice(0, 2048),
    merchantTrns: p.orderId,
    sourceCode,
    customer: { email: p.email.slice(0, 50), ...(lang ? { requestLang: lang } : {}) },
    paymentTimeout: 1800,
    disableExactAmount: false,
    allowRecurring: false,
    preauth: false,
    maxInstallments: 0,
    ...(p.klarna
      ? {
          klarnaOrderOptions: {
            billingAddress: { email: p.email },
            orderLines: [
              {
                name: p.title.slice(0, 255),
                type: "digital",
                reference: p.orderId,
                quantity: 1,
                unitPrice: p.amountCents,
                totalAmount: p.amountCents,
              },
            ],
          },
        }
      : {}),
  };
};
const orderCodeOf = (raw: string) => {
  const code = rawNumber(raw, "orderCode");
  if (!code) throw new VivaError(502, "Viva returned no order code");
  return code;
};

/** A payment order on the platform's marketplace account (resale): everything stays with the platform until a run transfers the share. */
export async function createOrder(c: VivaConfig, p: OrderInput): Promise<string> {
  return orderCodeOf(
    (await api(c, "marketplace", "POST", "checkout/v2/orders", orderBody(p, market(c).sourceCode))).raw,
  );
}

/** A payment order for an ISV merchant (agency): the buyer pays the organisation, Viva withholds `isvAmountCents` for the platform. */
export async function createIsvOrder(
  c: VivaConfig,
  p: OrderInput & { merchantId: string; sourceCode: string; isvAmountCents: number },
): Promise<string> {
  const path = `checkout/v2/isv/orders?merchantId=${encodeURIComponent(p.merchantId)}`;
  return orderCodeOf(
    (await api(c, "isv", "POST", path, { ...orderBody(p, p.sourceCode), isvAmount: p.isvAmountCents })).raw,
  );
}

/** A transaction as Academy books it: its order, its state (F finished, R refunded, M… disputes), its amount in cents. */
export interface VivaTransaction {
  id: string;
  orderCode: string | null;
  statusId: string;
  amountCents: number;
  email: string | null;
  fullName: string | null;
  cardCountry: string | null;
}
export async function getTransaction(
  c: VivaConfig,
  transactionId: string,
  merchantId: string | null,
): Promise<VivaTransaction> {
  const { raw, json } = merchantId
    ? await api(
        c,
        "isv",
        "GET",
        `checkout/v2/isv/transactions/${encodeURIComponent(transactionId)}?merchantId=${encodeURIComponent(merchantId)}`,
      )
    : await api(c, "marketplace", "GET", `checkout/v2/transactions/${encodeURIComponent(transactionId)}`);
  return transactionOf(transactionId, raw, json);
}
const transactionOf = (id: string, raw: string, json: Obj): VivaTransaction => ({
  id,
  orderCode: rawNumber(raw, "orderCode"),
  statusId: String(json.statusId ?? ""),
  // Viva reads amounts back in euros, not cents.
  amountCents: Math.round(Math.abs(Number(json.amount ?? 0)) * 100),
  email: json.email ?? null,
  fullName: json.fullName ?? null,
  cardCountry: json.cardCountryCode ?? null,
});

// ── Moving money ──

/** From the platform's balance to an organisation's connected account (the share of resale sales), at once. */
export async function transfer(
  c: VivaConfig,
  p: { connectedAccountId: string; amountCents: number; description: string },
): Promise<string> {
  const { json } = await api(c, "marketplace", "POST", "platforms/v1/transfers", {
    amount: p.amountCents,
    connectedAccountId: p.connectedAccountId,
    description: p.description.slice(0, 1024),
  });
  if (typeof json.transferId !== "string") throw new VivaError(502, "Viva returned no transfer");
  return json.transferId;
}

// ── An organisation's own merchant account, outside the marketplace (ADR 0271) ──

/**
 * The organisation's own Viva account as it entered it: the merchant id and API key (Basic auth on
 * the older host: the webhook key, payment sources) and its Smart Checkout client (OAuth: payment
 * orders, transactions). No platform account is involved.
 */
export interface VivaMerchant {
  merchantId: string;
  apiKey: string;
  clientId: string;
  clientSecret: string;
  urls: VivaUrls;
}

const merchantBasic = (m: VivaMerchant) => basic(m.merchantId, m.apiKey);
const merchantApi = async (m: VivaMerchant, method: "GET" | "POST", path: string, body?: unknown) =>
  send(`${m.urls.api}/${path}`, `Bearer ${await token(m, m.clientId, m.clientSecret)}`, method, body);

/** Checks the credentials before they are stored: the client gets a token, the API key reads the webhook key. Returns what Viva refused. */
export async function checkMerchant(m: VivaMerchant): Promise<"client" | "key" | null> {
  const refused = (err: unknown) =>
    err instanceof VivaError && (err.status === 400 || err.status === 401 || err.status === 403);
  try {
    await token(m, m.clientId, m.clientSecret);
  } catch (err) {
    if (refused(err)) return "client";
    throw err;
  }
  try {
    await merchantWebhookKey(m);
  } catch (err) {
    if (refused(err)) return "key";
    throw err;
  }
  return null;
}

/** The key Viva asks for when it checks a webhook address of the merchant's account. */
export async function merchantWebhookKey(m: VivaMerchant): Promise<string> {
  const { json } = await send(`${m.urls.legacy}/api/messages/config/token`, merchantBasic(m), "GET");
  const key = json.Key ?? json.key;
  if (typeof key !== "string") throw new VivaError(502, "Viva returned no webhook key");
  return key;
}

/** A payment source in the merchant's account whose return addresses point at Academy. One that exists already (409) is fine. */
export async function createMerchantSource(
  m: VivaMerchant,
  p: { sourceCode: string; domain: string; pathSuccess: string; pathFail: string },
): Promise<void> {
  try {
    await send(`${m.urls.legacy}/api/sources`, merchantBasic(m), "POST", {
      name: "Academy",
      sourceCode: p.sourceCode,
      domain: p.domain,
      isSecure: true,
      pathSuccess: p.pathSuccess,
      pathFail: p.pathFail,
    });
  } catch (err) {
    if (!(err instanceof VivaError && err.status === 409)) throw err;
  }
}

/** A payment order on the merchant's own account: the buyer pays the organisation, nothing is withheld. */
export async function createMerchantOrder(m: VivaMerchant, p: OrderInput & { sourceCode: string }): Promise<string> {
  return orderCodeOf((await merchantApi(m, "POST", "checkout/v2/orders", orderBody(p, p.sourceCode))).raw);
}

export async function getMerchantTransaction(m: VivaMerchant, transactionId: string): Promise<VivaTransaction> {
  const { raw, json } = await merchantApi(m, "GET", `checkout/v2/transactions/${encodeURIComponent(transactionId)}`);
  return transactionOf(transactionId, raw, json);
}
