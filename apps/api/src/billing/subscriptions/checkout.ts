/**
 * Buying a plan: the organisation's Checkout with its packs and add-ons, the waiting rows in one transaction, and
 * Stripe last, so a failure there ends the rows again.
 */
import type { PricingPlanKey } from "@academy/contracts";
import { platformVoucherFor, recordRedemption } from "../../payments/platform-vouchers.js";
import type { Sql, Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { ADDON_NAMES, addonCatalogue } from "../addons.js";
import { offerStripe } from "../../payments/offers-stripe.js";
import { StripeError, type StripeConfig } from "../../payments/stripe.js";
import { ensureProduct, lineItems, planCoupon, planProducts, stripeAccountId, type PlanLines } from "./products.js";
import {
  addonUnit,
  currentOrgSubscription,
  encoded,
  httpsUrl,
  platformStripe,
  priceOf,
  type OrgDeps,
  type OrgSubRow,
  type PlanAddonChoice,
  type PlanPrice,
} from "./shared.js";
import { failedWith } from "../../logging/ignored.js";

/**
 * The add-ons booked with a plan, checked against the catalogue for that plan: paid once (a line on
 * the plan's Checkout) or a lab node (ordered with it, charged once connected). Asked-for ones and
 * storage aren't booked here.
 */
async function planAddons(sql: Sql | Tx, plan: PricingPlanKey, interval: "month" | "year", list: PlanAddonChoice[]) {
  const catalogue = await addonCatalogue(sql);
  return list.map((c) => {
    const a = catalogue.find((x) => x.key === c.addon);
    const bookable =
      a?.published &&
      a.plans.includes(plan) &&
      (a.kind === "one_time" ? a.onceCents !== null : a.kind === "recurring" && a.key === "lab_node");
    if (!a || !bookable) throw new HttpError(409, "addon_unavailable", `${c.addon} can't be booked with this plan`);
    if (c.quantity > a.maxQuantity)
      throw new HttpError(400, "addon_quantity", `at most ${a.maxQuantity} of ${c.addon}`);
    return a.kind === "one_time"
      ? { kind: "once" as const, key: a.key, quantity: c.quantity, unitCents: a.onceCents!, currency: a.currency }
      : {
          kind: "node" as const,
          key: a.key,
          quantity: c.quantity,
          unitCents: addonUnit(a, interval),
          currency: a.currency,
        };
  });
}

type PlanAddon = Awaited<ReturnType<typeof planAddons>>[number];
type CheckoutPerson = Parameters<typeof startOrgCheckout>[1];
type CheckoutChoice = Parameters<typeof startOrgCheckout>[2];

/** The plan's line items with one line per add-on paid once; the add-ons split into paid once and lab nodes. */
async function checkoutLines(
  cfg: StripeConfig,
  choice: CheckoutChoice,
  priced: { p: PlanPrice; amount: number },
  extras: PlanAddon[],
) {
  const { extra, items } = lineItems(priced.p, priced.amount, {
    interval: choice.interval,
    packs: choice.extraPacks,
    automaticTax: cfg.automaticTax,
    products: await planProducts(cfg, choice.plan),
  });
  const once = extras.filter((a) => a.kind === "once"),
    nodes = extras.filter((a) => a.kind === "node");
  // Paid once: a line of its own on the plan's first invoice (Stripe takes one-time prices in a subscription's
  // Checkout).
  for (const a of once)
    items.push({
      quantity: a.quantity,
      price_data: {
        currency: a.currency,
        unit_amount: a.unitCents,
        product: await ensureProduct(cfg, { id: `academy_addon_${a.key}`, name: ADDON_NAMES[a.key] }),
        ...(cfg.automaticTax ? { tax_behavior: "exclusive" } : {}),
      } as never,
    });
  return { extra, items, once, nodes };
}

/** Everything the checkout's transaction writes: who buys what, at which price, with which voucher. */
interface CheckoutInput {
  deps: OrgDeps;
  cfg: StripeConfig;
  t: CheckoutPerson;
  choice: CheckoutChoice;
  p: PlanPrice;
  amount: number;
  extra: number | null;
  items: PlanLines["items"];
  once: PlanAddon[];
  nodes: PlanAddon[];
  voucher: Awaited<ReturnType<typeof platformVoucherFor>> | null;
  coupon: string | null;
  customer: { accountId: null; tenantId: string };
  account: string | null;
  live: boolean;
}

/** The rows one checkout opened, the waiting checkout it replaced, and the Checkout request stored with them. */
interface OpenedCheckout {
  row: OrgSubRow;
  orders: { id: string }[];
  replaced: OrgSubRow | null;
  request: ReturnType<typeof checkoutRequest>;
}

/** The Checkout Session's request for the new row: net prices, the buyer's VAT ID, an hour to pay. */
function checkoutRequest(x: CheckoutInput, made: OrgSubRow) {
  const { deps, cfg, t, items, coupon } = x;
  const metadata = { academy_org_plan: made.id, tenant_id: t.tenantId };
  return {
    mode: "subscription",
    line_items: items,
    customer_email: t.email,
    client_reference_id: made.id,
    success_url: `${deps.config.webUrl}/admin/plan?checkout=done`,
    cancel_url: `${deps.config.webUrl}/admin/plan`,
    metadata,
    subscription_data: { metadata },
    payment_method_collection: "always",
    billing_address_collection: "required",
    // Companies give their VAT ID: reverse charge within the EU.
    tax_id_collection: { enabled: true },
    // A company's purchase: Klarna is for consumers (ADR 0205).
    excluded_payment_method_types: ["klarna"],
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    locale: t.locale ?? "auto",
    ...(cfg.automaticTax ? { automatic_tax: { enabled: true } } : {}),
    ...(coupon ? { discounts: [{ coupon }] } : {}),
  };
}

/**
 * The organisation's lock, taken first in each of the checkout's transactions. FOR NO KEY UPDATE is enough: it
 * excludes another checkout's lock and the erasure (whose FOR UPDATE and DELETE conflict with it), and the
 * checkout changes no key of the tenant row. It lets rows that name the organisation be inserted meanwhile
 * (FOR KEY SHARE), which the checkout doesn't depend on: its plan rows are inserted only by a checkout, under this
 * lock; the waiting row it reads (currentOrgSubscription, a plain read) it ends only while it still waits
 * (`status = 'pending'`), and Stripe's reconciliation, which changes it elsewhere, never took this lock.
 */
const lockOrganisation = (tx: Tx, tenantId: string) =>
  tx`select id from tenants where id = ${tenantId} for no key update`;

/**
 * The checkout's steps in the database, under the organisation's lock: the waiting checkout it replaces ends,
 * the new row, its add-on orders and lab nodes, the voucher's redemption and the stored Checkout request.
 */
async function openCheckoutRows(tx: Tx, x: CheckoutInput): Promise<OpenedCheckout> {
  const { t, choice, p, amount, extra, once, nodes, voucher, customer, account, live } = x;
  await lockOrganisation(tx, t.tenantId);
  const existing = await currentOrgSubscription(tx, t.tenantId);
  if (existing && existing.status !== "pending")
    throw new HttpError(409, "plan_subscribed", "the organisation has a plan; change it instead");
  if (existing) {
    await tx`update organisation_subscriptions set status = 'expired', checkout_url = null where id = ${existing.id} and status = 'pending'`;
    // What was booked with it goes too.
    if (existing.checkoutId)
      await tx`update organisation_addon_orders set status = 'expired', checkout_url = null where checkout_id = ${existing.checkoutId} and status = 'pending'`;
    await tx`update organisation_subscription_addons set status = 'ended', ended_at = now() where subscription_id = ${existing.id} and status = 'requested'`;
  }
  const [made] = await tx<
    OrgSubRow[]
  >`insert into organisation_subscriptions (tenant_id, plan, interval, amount_cents, extra_packs, extra_cents, currency, stripe_account, stripe_live, created_by)
      values (${t.tenantId}, ${choice.plan}, ${choice.interval}, ${amount}, ${choice.extraPacks}, ${extra}, ${p.currency}, ${account}, ${live}, ${t.accountId}) returning *`;
  const booked = once.length
    ? await tx<
        { id: string }[]
      >`insert into organisation_addon_orders (tenant_id, addon, quantity, amount_cents, currency, status, stripe_account, stripe_live, created_by)
      select ${t.tenantId}, x.addon, x.quantity, x.amount, x.currency, 'pending', ${made!.stripeAccount}, ${live}, ${t.userId}
      from jsonb_to_recordset(${tx.json(once.map((a) => ({ addon: a.key, quantity: a.quantity, amount: a.unitCents * a.quantity, currency: a.currency })) as never)})
        as x(addon text, quantity int, amount int, currency text) returning id`
    : [];
  // A lab node is ordered with the plan: the team hears of it once the plan is paid, and it is charged once
  // connected (ADR 0415).
  for (const n of nodes)
    for (let i = 0; i < n.quantity; i++) {
      await tx`insert into organisation_subscription_addons (tenant_id, subscription_id, addon, status, unit_cents, interval, created_by)
        values (${t.tenantId}, ${made!.id}, ${n.key}, 'requested', ${n.unitCents}, ${choice.interval}, ${t.userId})`;
    }
  const req = checkoutRequest(x, made!);
  if (voucher)
    await recordRedemption(tx, {
      voucherId: voucher.voucher.id,
      kind: "organisation_plan",
      targetId: made!.id,
      customer,
      way: "checkout",
      discountCents: voucher.discountCents,
    });
  await tx`update organisation_subscriptions set checkout_request = ${tx.json(req as never)} where id = ${made!.id}`;
  return { row: made!, orders: booked, replaced: existing, request: req };
}

/**
 * Ends what one checkout opened: its row while it still waits, its add-on orders and lab nodes, and its voucher's
 * redemption, so the voucher is free again.
 */
async function endOpened(tx: Tx, opened: OpenedCheckout, voucher: CheckoutInput["voucher"]) {
  const { row, orders } = opened;
  await tx`update organisation_subscriptions set status = 'expired', checkout_url = null where id = ${row.id} and status = 'pending'`;
  if (orders.length)
    await tx`update organisation_addon_orders set status = 'expired' where id = any(${orders.map((o) => o.id)}::uuid[]) and status = 'pending'`;
  await tx`update organisation_subscription_addons set status = 'ended', ended_at = now() where subscription_id = ${row.id} and status = 'requested'`;
  if (voucher)
    await tx`delete from platform_voucher_redemptions where kind = 'organisation_plan' and target_id = ${row.id}`;
}

/**
 * Stripe last; when it fails, the rows waiting for it end and the voucher is free again. The organisation's row
 * is locked first, as the erasure locks it before the billing rows (FOR KEY SHARE: another checkout's lock
 * doesn't hold it up); an organisation erased meanwhile leaves the rows to end without it.
 */
async function abandonCheckout(deps: OrgDeps, opened: OpenedCheckout, voucher: CheckoutInput["voucher"]) {
  await deps.sql.begin(async (tx) => {
    await tx`select id from tenants where id = ${opened.row.tenantId} for key share`;
    await endOpened(tx, opened, voucher);
  });
}

/** What storing the session found: the row still waiting, the row ended meanwhile, or the organisation erased. */
type Stored = "stored" | "lost" | "gone";

/**
 * Stores the session on the row under the organisation's lock, taken first as in openCheckoutRows. Another
 * administrator's checkout started meanwhile has either ended this row already, or it waits and then finds the
 * session and the orders' Checkout stored, and ends them with the row. A row no longer waiting, or an organisation
 * erased meanwhile (its row then waits without a tenant), ends what this checkout booked, as when Stripe fails.
 */
async function storeSession(
  tx: Tx,
  opened: OpenedCheckout,
  voucher: CheckoutInput["voucher"],
  s: { tenantId: string; sessionId: string; url: string; discountCents?: number },
): Promise<Stored> {
  const [org] = await lockOrganisation(tx, s.tenantId);
  const [still] = org
    ? await tx`update organisation_subscriptions set checkout_id = ${s.sessionId}, checkout_url = ${s.url} where id = ${opened.row.id} and status = 'pending' returning id`
    : [];
  if (!still) {
    await endOpened(tx, opened, voucher);
    return org ? "lost" : "gone";
  }
  if (opened.orders.length)
    await tx`update organisation_addon_orders set checkout_id = ${s.sessionId} where id = any(${opened.orders.map((o) => o.id)}::uuid[])`;
  // Use Stripe's cent rounding once Checkout returns the actual discount on the eligible lines.
  if (voucher && s.discountCents !== undefined && s.discountCents !== voucher.discountCents)
    await tx`update platform_voucher_redemptions set discount_cents = ${s.discountCents}
      where voucher_id = ${voucher.voucher.id} and kind = 'organisation_plan' and target_id = ${opened.row.id} and way = 'checkout'`;
  return "stored";
}

/** Ends a Checkout Session at Stripe; the key is the row's, so asking again is the same request. */
const expireSession = (cfg: StripeConfig, sessionId: string, rowId: string) =>
  offerStripe(cfg, "POST", `checkout/sessions/${encoded(sessionId)}/expire`, {}, `expire-org-${rowId}`);

/** Ends a checkout's session at Stripe; a failure is logged (an error, so an event), the caller's answer stays its own. */
const expireOwnSession = (deps: OrgDeps, cfg: StripeConfig, sessionId: string, rowId: string) =>
  expireSession(cfg, sessionId, rowId).catch(
    failedWith("billing.checkout-expire", "organisation plan Checkout not expired", undefined, {
      log: deps.log,
      fields: { orgSubscription: rowId },
    }),
  );

/** Opens the organisation's Checkout for a plan, its packs and add-ons; returns the Checkout's URL. */
export async function startOrgCheckout(
  deps: OrgDeps,
  t: { tenantId: string; accountId: string | null; userId: string; email: string; locale: string | null },
  choice: { plan: PricingPlanKey; interval: "month" | "year"; extraPacks: number; addons?: PlanAddonChoice[] },
  voucherCode?: string,
): Promise<string> {
  const cfg = platformStripe(deps.config);
  if (!cfg) throw new HttpError(409, "plan_unavailable", "plans can't be bought at the moment");
  const { p, amount } = await priceOf(deps.sql, choice.plan, choice.interval);
  // Everything that can refuse the choice comes first: a wrong add-on leaves a waiting checkout as it is.
  const extras = await planAddons(deps.sql, choice.plan, choice.interval, choice.addons ?? []);
  const before = await currentOrgSubscription(deps.sql, t.tenantId);
  if (before && before.status !== "pending")
    throw new HttpError(409, "plan_subscribed", "the organisation has a plan; change it instead");
  const { extra, items, once, nodes } = await checkoutLines(cfg, choice, { p, amount }, extras);
  // The voucher covers the plan and learner packs. Each one-time add-on is charged in full (ADR 0222).
  const customer = { accountId: null, tenantId: t.tenantId };
  const voucher = voucherCode
    ? await platformVoucherFor(deps.sql, voucherCode, {
        kind: "organisation_plan",
        amountCents: amount + (extra ?? 0) * choice.extraPacks,
        currency: p.currency,
        customer,
      })
    : null;
  const coupon = voucher ? await planCoupon(deps.sql, cfg, voucher.voucher) : null;
  const live = /^(sk|rk)_live_/.test(cfg.secretKey);
  const account = await stripeAccountId(cfg);
  const input: CheckoutInput = {
    deps,
    cfg,
    t,
    choice,
    p,
    amount,
    extra,
    items,
    once,
    nodes,
    voucher,
    coupon,
    customer,
    account,
    live,
  };
  // One waiting checkout per organisation: the steps in the database go together, under the
  // organisation's lock, so two administrators at once can't open two.
  const opened = await deps.sql.begin(async (tx) => openCheckoutRows(tx, input));
  const { row, replaced, request } = opened;
  // The checkout it replaced ends at Stripe too; if that fails it is logged (an event): its session could still be paid.
  if (replaced?.checkoutId) await expireOwnSession(deps, cfg, replaced.checkoutId, replaced.id);
  // Ending what this checkout booked after a failure: if that fails too, the rows wait and the voucher stays taken.
  const abandonFailed = failedWith(
    "billing.checkout-abandon",
    "a failed plan Checkout's rows couldn't be ended: they wait and its voucher stays taken",
    undefined,
    { log: deps.log, fields: { orgSubscription: row.id } },
  );
  let session: Record<string, any>;
  try {
    session = await offerStripe(cfg, "POST", "checkout/sessions", request, `org-plan-${row.id}`);
  } catch (err) {
    await abandonCheckout(deps, opened, voucher).catch(abandonFailed);
    throw err;
  }
  // offerStripe throws on an answer without an id (only a list may lack one), so the session always has one.
  const sessionId = String(session.id);
  const url = httpsUrl(session.url);
  if (!url) {
    await abandonCheckout(deps, opened, voucher).catch(abandonFailed);
    // Nobody can be sent to the session Stripe made, so it ends at Stripe too. If that fails it is logged: the
    // answer stays the missing address.
    await expireOwnSession(deps, cfg, sessionId, row.id);
    throw new StripeError(502, "missing Checkout URL");
  }
  let stored: Stored;
  try {
    const discount = session.total_details?.amount_discount;
    stored = await deps.sql.begin((tx) =>
      storeSession(tx, opened, voucher, {
        tenantId: t.tenantId,
        sessionId,
        url,
        discountCents: Number.isSafeInteger(discount) && discount >= 0 ? discount : undefined,
      }),
    );
  } catch (err) {
    // Storing failed (a deadlock, a lost connection): the session ends at Stripe so no session stays open for a
    // row that won't be stored, then what this checkout booked ends (abandonCheckout), and the error goes on as it
    // was.
    await expireOwnSession(deps, cfg, sessionId, row.id);
    await abandonCheckout(deps, opened, voucher).catch(abandonFailed);
    throw err;
  }
  // Another administrator's checkout came first, or the organisation is gone: this session ends at Stripe too.
  if (stored !== "stored") {
    await expireOwnSession(deps, cfg, sessionId, row.id);
    if (stored === "gone") throw notFound("organisation");
    throw new HttpError(409, "checkout_pending", "another administrator started a checkout for the plan a moment ago");
  }
  return url;
}
