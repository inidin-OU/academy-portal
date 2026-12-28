/**
 * Add-ons bought once or asked for (ADR 0413). Paid once: onboarding and packs of factory runs, net
 * at Stripe Checkout in the platform's account, with the VAT ID asked there; once paid, a pack adds
 * its runs and onboarding opens a ticket for the platform's team. Asked for: hours and Enterprise
 * onboarding, a ticket the team quotes and invoices.
 * Every state is read back from Stripe; the webhook only says what to read.
 */

import type { AddonOrderStatus, AddonOrderView, OrganisationAddonKey, Locale } from "@academy/contracts";
import type { Config } from "../config.js";
import type { Sql, Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import type { Mailer } from "../mail/mailer.js";
import { fileTicket } from "../modules/tickets/routes.js";
import { offerStripe, providerId } from "../payments/offers-stripe.js";
import { StripeError, type StripeConfig, type StripeEvent } from "../payments/stripe.js";
import { ADDON_NAMES, addonCatalogue } from "./addons.js";
import { effectivePlan } from "./plans.js";
import { addRunCredit } from "./runs.js";
import { currentOrgSubscription, ensureProduct, stripeAccountId } from "./subscriptions.js";
import { requireAddonPlan } from "./subscriptions/addon-eligibility.js";
import { failedWith } from "../logging/ignored.js";

/** What the add-on orders need: the database, the settings for Stripe, mail for tickets, a log. */
export interface AddonDeps {
  sql: Sql;
  config: Config;
  mailer: Mailer;
  log: { warn(obj: unknown, msg?: string): void; error(obj: unknown, msg?: string): void };
}

const NAMES = ADDON_NAMES;

interface OrderRow {
  id: string;
  tenantId: string | null;
  addon: OrganisationAddonKey;
  quantity: number;
  amountCents: number | null;
  currency: string;
  status: AddonOrderStatus;
  checkoutId: string | null;
  checkoutUrl: string | null;
  ticketId: string | null;
  message: string;
  createdBy: string | null;
  createdAt: Date;
  paidAt: Date | null;
}
const encoded = encodeURIComponent;
/** A Stripe object as offerStripe returns it. */
type StripeObj = Awaited<ReturnType<typeof offerStripe>>;
const view = (r: OrderRow): AddonOrderView => ({
  id: r.id,
  addon: r.addon,
  quantity: r.quantity,
  amountCents: r.amountCents,
  currency: r.currency,
  status: r.status,
  createdAt: r.createdAt.toISOString(),
  paidAt: r.paidAt?.toISOString() ?? null,
});

/** The organisation's last 20 add-on orders that didn't expire, the newest first. */
export async function addonOrders(sql: Sql, tenantId: string): Promise<AddonOrderView[]> {
  return (
    await sql<
      OrderRow[]
    >`select * from organisation_addon_orders where tenant_id = ${tenantId} and status <> 'expired' order by created_at desc limit 20`
  ).map(view);
}

/** The add-on from the catalogue, if this organisation may have it now, in this kind and quantity. */
async function offered(
  sql: Sql | Tx,
  tenantId: string,
  key: OrganisationAddonKey,
  kind: "one_time" | "on_request",
  quantity: number,
) {
  const plan = await effectivePlan(sql, tenantId);
  const addon = (await addonCatalogue(sql)).find((a) => a.key === key);
  if (!addon || !addon.published || addon.kind !== kind)
    throw new HttpError(409, "addon_unavailable", "this add-on can't be had with the organisation's plan");
  requireAddonPlan(addon, plan.key, (await currentOrgSubscription(sql, tenantId))?.pendingChange);
  if (quantity > addon.maxQuantity) throw new HttpError(400, "addon_quantity", `at most ${addon.maxQuantity} at once`);
  return addon;
}

/** Serialize an order with plan changes and erasure before reading the offered terms again. */
async function lockOrderPlan(tx: Tx, tenantId: string) {
  await tx`select id from tenants where id = ${tenantId} for key share`;
  await tx`select id from organisation_subscriptions where tenant_id = ${tenantId}
    and status in ('pending','active','trialing','past_due') order by created_at desc limit 1 for update`;
}

/** Opens a Stripe Checkout for an add-on paid once; returns its address. */
export async function startAddonCheckout(
  deps: AddonDeps,
  t: { tenantId: string; userId: string; email: string; locale: Locale | null },
  choice: { addon: OrganisationAddonKey; quantity: number },
): Promise<string> {
  const cfg = deps.config.stripe;
  if (!cfg) throw new HttpError(409, "addon_unavailable", "add-ons can't be bought at the moment");
  const addon = await offered(deps.sql, t.tenantId, choice.addon, "one_time", choice.quantity);
  // An open Checkout for the same add-on gives way: one way to pay at a time.
  // One booked with a plan waits for that plan's Checkout (ADR 0419): it stays.
  const open = await deps.sql<
    OrderRow[]
  >`select * from organisation_addon_orders o where tenant_id = ${t.tenantId} and addon = ${addon.key} and status = 'pending'
    and not exists (select 1 from organisation_subscriptions s where s.checkout_id = o.checkout_id)`;
  for (const o of open) {
    if (o.checkoutId)
      await offerStripe(
        cfg,
        "POST",
        `checkout/sessions/${encoded(o.checkoutId)}/expire`,
        {},
        `expire-addon-${o.id}`,
      ).catch(
        failedWith(
          "billing.addon-checkout-expire",
          "an add-on's open Checkout couldn't be ended at Stripe: it can still be paid until it runs out",
          null,
          { fields: { addonOrder: o.id } },
        ),
      );
    await deps.sql`update organisation_addon_orders set status = 'expired', checkout_url = null where id = ${o.id} and status = 'pending'`;
  }
  const product = await ensureProduct(cfg, { id: `academy_addon_${addon.key}`, name: NAMES[addon.key] });
  // The organisation's Stripe customer from its plan, so its invoices stay together.
  const [known] = await deps.sql<
    { customerId: string }[]
  >`select customer_id from organisation_subscriptions where tenant_id = ${t.tenantId} and customer_id is not null order by created_at desc limit 1`;
  const live = /^(sk|rk)_live_/.test(cfg.secretKey);
  const account = await stripeAccountId(cfg);
  const [row] = await deps.sql.begin(async (tx) => {
    await lockOrderPlan(tx, t.tenantId);
    const current = await offered(tx, t.tenantId, choice.addon, "one_time", choice.quantity);
    if (current.onceCents === null) throw new HttpError(409, "addon_unavailable", "this add-on has no one-time price");
    return tx<
      OrderRow[]
    >`insert into organisation_addon_orders (tenant_id, addon, quantity, amount_cents, currency, status, stripe_account, stripe_live, created_by)
      values (${t.tenantId}, ${current.key}, ${choice.quantity}, ${current.onceCents * choice.quantity}, ${current.currency}, 'pending', ${account}, ${live}, ${t.userId}) returning *`;
  });
  if (!row || row.amountCents === null) throw new Error("failed to store the add-on price");
  const metadata = { academy_addon_order: row.id, tenant_id: t.tenantId };
  const session = await offerStripe(
    cfg,
    "POST",
    "checkout/sessions",
    {
      mode: "payment",
      line_items: [
        {
          quantity: choice.quantity,
          price_data: {
            currency: row.currency,
            unit_amount: row.amountCents / row.quantity,
            product,
            ...(cfg.automaticTax ? { tax_behavior: "exclusive" } : {}),
          },
        },
      ],
      ...(known
        ? { customer: known.customerId, customer_update: { name: "auto", address: "auto" } }
        : { customer_email: t.email, customer_creation: "always" }),
      client_reference_id: row.id,
      metadata,
      payment_intent_data: { metadata },
      success_url: `${deps.config.webUrl}/admin/plan?addon=done`,
      cancel_url: `${deps.config.webUrl}/admin/plan`,
      billing_address_collection: "required",
      // Companies give their VAT ID: reverse charge within the EU. Never Klarna for a company.
      tax_id_collection: { enabled: true },
      excluded_payment_method_types: ["klarna"],
      ...(cfg.invoices ? { invoice_creation: { enabled: true } } : {}),
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      locale: t.locale ?? "auto",
      ...(cfg.automaticTax ? { automatic_tax: { enabled: true } } : {}),
    },
    `addon-order-${row.id}`,
  );
  const url = typeof session.url === "string" && session.url.startsWith("https://") ? session.url : null;
  if (!url) throw new StripeError(502, "missing Checkout URL");
  await deps.sql`update organisation_addon_orders set checkout_id = ${String(session.id)}, checkout_url = ${url} where id = ${row.id}`;
  return url;
}

/** Tells the platform's team in its ticket queue, as the person who ordered. */
async function tellTeam(deps: AddonDeps, o: OrderRow, body: string): Promise<string | null> {
  if (!o.tenantId) return null;
  const [who] = await deps.sql<
    { name: string; accountId: string | null }[]
  >`select name, account_id from users where id = ${o.createdBy}`;
  const { id } = await fileTicket(
    { sql: deps.sql, mailer: deps.mailer, config: deps.config, log: deps.log },
    {
      tenantId: o.tenantId,
      reporterAccountId: who?.accountId ?? null,
      reporterUserId: o.createdBy,
      reporterName: who?.name ?? "",
      queue: "platform",
      subject: `${NAMES[o.addon]}${o.quantity > 1 ? ` × ${o.quantity}` : ""}`,
      category: "billing",
      priority: "normal",
      body,
      context: { page: "/admin/plan", addonOrder: o.id, addon: o.addon },
    },
  );
  return id;
}

/** Paid at Stripe with no organisation left to take the runs: visible to the team (the order's id only). */
const noOrganisation = (deps: AddonDeps, orderId: string) =>
  deps.log.warn({ addonOrder: orderId }, "paid pack of an erased organisation: no runs added");

/**
 * What a paid order brings: runs for a pack, a ticket for onboarding. Runs once, guarded by the status. The
 * organisation's row is locked before the order, as the erasure locks it first (ADR 0315, lock order); FOR KEY
 * SHARE is what the runs' reference to it takes anyway. An organisation erased meanwhile gets nothing, as an order
 * that already shows no organisation: the order stays paid, and in both cases a warning names it.
 */
async function fulfil(deps: AddonDeps, o: OrderRow): Promise<void> {
  const addon = (await addonCatalogue(deps.sql)).find((a) => a.key === o.addon);
  const runs = (addon?.effect.factoryRuns ?? 0) * o.quantity;
  if (runs > 0 && !o.tenantId) return noOrganisation(deps, o.id);
  if (runs > 0) {
    await deps.sql.begin(async (tx) => {
      const [org] = await tx`select id from tenants where id = ${o.tenantId} for key share`;
      if (!org) return noOrganisation(deps, o.id);
      const [taken] =
        await tx`update organisation_addon_orders set status = 'fulfilled' where id = ${o.id} and status = 'paid' returning 1`;
      if (taken) await addRunCredit(tx, { tenantId: o.tenantId!, runs, orderId: o.id, note: NAMES[o.addon] });
    });
    return;
  }
  // Onboarding is the team's work: the ticket is the order, and stays "paid" until the team is done.
  const [o2] = await deps.sql<
    OrderRow[]
  >`select * from organisation_addon_orders where id = ${o.id} and status = 'paid' and ticket_id is null`;
  if (!o2) return;
  const ticket = await tellTeam(
    deps,
    o2,
    `Paid at Stripe: ${NAMES[o2.addon]}${o2.quantity > 1 ? ` × ${o2.quantity}` : ""}, ${((o2.amountCents ?? 0) / 100).toFixed(2)} ${o2.currency.toUpperCase()} net. Please get in touch to plan it.`,
  );
  await deps.sql`update organisation_addon_orders set ticket_id = ${ticket} where id = ${o2.id} and ticket_id is null`;
}

/**
 * Checks that the Checkout is the order's: a line of the organisation's plan Checkout (ADR 0419) or a Checkout of its
 * own. Returns the plan's row id when booked with a plan.
 */
async function checkoutBinding(deps: AddonDeps, o: OrderRow, session: StripeObj): Promise<string | null> {
  // Booked with a plan (ADR 0419), the order is a line of the plan's Checkout; else a Checkout of its own.
  const planId =
    session.mode === "subscription" && typeof session.metadata?.academy_org_plan === "string"
      ? session.metadata.academy_org_plan
      : null;
  if (planId) {
    const [plan] =
      await deps.sql`select 1 from organisation_subscriptions where id = ${planId} and checkout_id = ${o.checkoutId} and tenant_id is not distinct from ${o.tenantId}`;
    if (!plan) throw new StripeError(502, "Checkout binding mismatch");
  } else if (session.metadata?.academy_addon_order !== o.id || session.mode !== "payment")
    throw new StripeError(502, "Checkout binding mismatch");
  return planId;
}

/** What was paid must be what was sold: the whole Checkout (`checkoutId`), or the order's line on the plan's. */
async function checkPaidAmount(
  cfg: StripeConfig,
  o: OrderRow,
  checkoutId: string,
  session: StripeObj,
  planId: string | null,
): Promise<void> {
  if (planId) {
    const lines = await offerStripe(cfg, "GET", `checkout/sessions/${encoded(checkoutId)}/line_items`, {
      limit: 100,
    });
    const line = ((lines.data ?? []) as Record<string, any>[]).find(
      (l) => providerId(l.price?.product) === `academy_addon_${o.addon}`,
    );
    if (
      !line ||
      Number(line.quantity) !== o.quantity ||
      Number(line.amount_subtotal) !== o.amountCents ||
      String(line.currency) !== o.currency
    )
      throw new StripeError(502, "add-on amount mismatch");
  } else if (Number(session.amount_subtotal) !== o.amountCents || String(session.currency) !== o.currency)
    throw new StripeError(502, "add-on amount mismatch");
}

/** Reads the order's Checkout back from Stripe and moves it on. */
export async function refreshAddonOrder(deps: AddonDeps, id: string): Promise<void> {
  const cfg = deps.config.stripe;
  const [o] = await deps.sql<OrderRow[]>`select * from organisation_addon_orders where id = ${id}`;
  if (!cfg || !o?.checkoutId) return;
  const session = await offerStripe(cfg, "GET", `checkout/sessions/${encoded(o.checkoutId)}`);
  const planId = await checkoutBinding(deps, o, session);
  if (session.status === "complete" && session.payment_status === "paid") {
    await checkPaidAmount(cfg, o, o.checkoutId, session, planId);
    await deps.sql`update organisation_addon_orders set status = 'paid', paid_at = now(), payment_intent = ${providerId(session.payment_intent)},
      customer_id = ${providerId(session.customer)}, checkout_url = null, synced_at = now() where id = ${o.id} and status = 'pending'`;
  } else if (session.status === "expired") {
    await deps.sql`update organisation_addon_orders set status = 'expired', checkout_url = null, synced_at = now() where id = ${o.id} and status = 'pending'`;
  }
  const [now] = await deps.sql<OrderRow[]>`select * from organisation_addon_orders where id = ${o.id}`;
  if (now?.status === "paid") await fulfil(deps, now);
}

/** The platform account's webhook: Checkout events of add-on orders. */
export async function applyAddonEvent(
  deps: AddonDeps,
  event: StripeEvent,
  scope: { tenantId: string } | "server",
): Promise<string | null> {
  if (scope !== "server" || !event.type.startsWith("checkout.session.")) return null;
  const obj = event.data.object;
  const meta = (obj.metadata ?? {}) as Record<string, unknown>;
  const id = typeof meta.academy_addon_order === "string" ? meta.academy_addon_order : null;
  // Add-ons booked with a plan share its Checkout (ADR 0419): each of them is read back.
  const orders = id
    ? await deps.sql<
        { id: string }[]
      >`select id from organisation_addon_orders where id = ${id} and checkout_id = ${providerId(obj)}`
    : await deps.sql<{ id: string }[]>`select id from organisation_addon_orders where checkout_id = ${providerId(obj)}`;
  if (!orders.length) return null;
  for (const o of orders) await refreshAddonOrder(deps, o.id);
  return "organisation add-on";
}

/**
 * Orders still open after a while: Stripe is asked again (a lost webhook), at most every 10 minutes each. A paid
 * onboarding of an erased organisation (no tenant) is left out: nobody is left to plan it with, and asked every
 * minute it would take a place among the 20 from newer orders.
 */
export async function sweepAddonOrders(deps: AddonDeps): Promise<void> {
  if (!deps.config.stripe) return;
  const due = await deps.sql<{ id: string }[]>`select id from organisation_addon_orders
    where (status = 'pending' and created_at < now() - interval '5 minutes' and (synced_at is null or synced_at < now() - interval '10 minutes'))
       or (status = 'paid' and ticket_id is null and addon like 'onboarding_%' and tenant_id is not null)
    order by created_at limit 20`;
  for (const o of due) {
    try {
      await refreshAddonOrder(deps, o.id);
    } catch (err) {
      deps.log.error({ err, addonOrder: o.id }, "add-on order reconciliation failed");
    }
    await deps.sql`update organisation_addon_orders set synced_at = now() where id = ${o.id}`;
  }
}

/** How many add-on requests an organisation may send: each opens a ticket for the platform's team. */
export const REQUEST_LIMITS = { hour: 10, day: 30 };

/** An add-on the team quotes (ADR 0413): a ticket with what the organisation needs. */
export async function requestAddon(
  deps: AddonDeps,
  t: { tenantId: string; userId: string },
  body: { addon: OrganisationAddonKey; quantity: number; message: string },
): Promise<AddonOrderView> {
  const [sent] = await deps.sql<{ hour: number; day: number }[]>`
    select count(*) filter (where created_at > now() - interval '1 hour')::int as hour, count(*)::int as day
    from organisation_addon_orders where tenant_id = ${t.tenantId} and status = 'requested' and created_at > now() - interval '1 day'`;
  if (sent!.hour >= REQUEST_LIMITS.hour || sent!.day >= REQUEST_LIMITS.day) {
    throw new HttpError(
      429,
      "too_many_attempts",
      "your organisation sent many requests lately; the platform's team answers them, try again later",
    );
  }
  const { addon, row } = await deps.sql.begin(async (tx) => {
    await lockOrderPlan(tx, t.tenantId);
    const addon = await offered(tx, t.tenantId, body.addon, "on_request", body.quantity);
    const [row] = await tx<
      OrderRow[]
    >`insert into organisation_addon_orders (tenant_id, addon, quantity, amount_cents, currency, status, message, created_by)
      values (${t.tenantId}, ${addon.key}, ${body.quantity}, ${null}, ${addon.currency}, 'requested', ${body.message}, ${t.userId}) returning *`;
    return { addon, row };
  });
  const rate = addon.onceCents
    ? ` (${(addon.onceCents / 100).toFixed(2)} ${addon.currency.toUpperCase()} net per hour)`
    : "";
  const ticket = await tellTeam(
    deps,
    row!,
    `Asked for: ${NAMES[addon.key]}${body.quantity > 1 ? `, about ${body.quantity}` : ""}${rate}.\n\n${body.message}`,
  );
  await deps.sql`update organisation_addon_orders set ticket_id = ${ticket} where id = ${row!.id}`;
  return view(row!);
}
