/**
 * Recurring add-ons on the plan's subscription (ADR 0415), first a lab node of the organisation's
 * own. Ordering asks the platform's team to set the node up (a ticket); nothing is charged yet.
 * Once a node of the organisation is connected, its item goes on the subscription and Stripe
 * invoices it at once, pro rata for the rest of the term. Cancelled, it runs until the end of the paid term;
 * its item goes shortly before the term renews, so nothing paid for is credited and nothing more is charged.
 */

import type { RecurringAddonView } from "@academy/contracts";
import type { Config } from "../config.js";
import type { Sql } from "../db/client.js";
import { HttpError, notFound } from "../errors.js";
import type { Mailer } from "../mail/mailer.js";
import { noteTicket, ticketRefs } from "../modules/tickets/console.js";
import { fileTicket } from "../modules/tickets/routes.js";
import { offerStripe } from "../payments/offers-stripe.js";
import { addonCatalogue } from "./addons.js";
import { requireAddonPlan } from "./subscriptions/addon-eligibility.js";
import {
  addonProductOf,
  addonUnit,
  currentOrgSubscription,
  ensureProduct,
  reconcileOrg,
  type OrgSubRow,
} from "./subscriptions.js";

/** What the recurring add-ons need: the database, the settings for Stripe, mail for tickets, a log. */
export interface RecurringDeps {
  sql: Sql;
  config: Config;
  mailer: Mailer;
  log: { warn(obj: unknown, msg?: string): void; error(obj: unknown, msg?: string): void };
}

interface Row {
  id: string;
  tenantId: string | null;
  subscriptionId: string;
  addon: "lab_node" | "storage_100gb";
  status: RecurringAddonView["status"];
  unitCents: number;
  interval: "month" | "year";
  stripeItemId: string | null;
  labNodeId: string | null;
  ticketId: string | null;
  createdBy: string | null;
  requestedAt: Date;
  activeFrom: Date | null;
  endsAt: Date | null;
  plans?: RecurringAddonView["plans"];
}
const encoded = encodeURIComponent;
const LIVE = ["trialing", "active", "past_due"];
const view = (r: Row): RecurringAddonView => ({
  id: r.id,
  addon: r.addon,
  status: r.status,
  unitCents: r.unitCents,
  interval: r.interval,
  requestedAt: r.requestedAt.toISOString(),
  activeFrom: r.activeFrom?.toISOString() ?? null,
  endsAt: r.endsAt?.toISOString() ?? null,
  ...(r.plans ? { plans: r.plans } : {}),
});

/** The organisation's recurring add-ons: those not ended, and those ended within 30 days, the newest first. */
export async function recurringAddons(sql: Sql, tenantId: string): Promise<RecurringAddonView[]> {
  return (
    await sql<
      Row[]
    >`select a.*, c.plans from organisation_subscription_addons a left join organisation_addons c on c.key = a.addon
    where a.tenant_id = ${tenantId} and (a.status <> 'ended' or a.id in (
      select id from organisation_subscription_addons where tenant_id = ${tenantId} and status = 'ended'
      and ended_at > now() - interval '30 days' order by requested_at desc limit 20)) order by a.requested_at desc`
  ).map(view);
}

/** Orders one lab node: the platform's team is asked to set it up; billing starts when it is connected. */
export async function orderLabNode(
  deps: RecurringDeps,
  t: { tenantId: string; userId: string },
): Promise<RecurringAddonView> {
  const sub = await currentOrgSubscription(deps.sql, t.tenantId);
  if (!sub || !LIVE.includes(sub.status) || !sub.subscriptionId)
    throw new HttpError(409, "addon_needs_subscription", "a lab node comes with a plan the organisation pays for");
  // Counted and ordered under the subscription's lock: two orders at once can't pass the limit together.
  const row = await deps.sql.begin(async (tx) => {
    // The organisation's row first, as the erasure locks it before the subscription (ADR 0315, lock order).
    // FOR KEY SHARE is what the new row's reference to it takes anyway; an erased organisation orders nothing.
    const [org] = await tx`select id from tenants where id = ${t.tenantId} for key share`;
    if (!org) throw notFound("organisation");
    const [current] = await tx<OrgSubRow[]>`select * from organisation_subscriptions where id = ${sub.id} for update`;
    if (!current || !LIVE.includes(current.status) || !current.subscriptionId)
      throw new HttpError(409, "addon_needs_subscription", "a lab node comes with a plan the organisation pays for");
    if (current.cancelAtPeriodEnd) throw new HttpError(409, "plan_ending", "the plan is cancelled; keep it first");
    const addon = (await addonCatalogue(tx)).find((a) => a.key === "lab_node");
    if (!addon?.published || addon.kind !== "recurring")
      throw new HttpError(409, "addon_unavailable", "this add-on can't be had with the organisation's plan");
    requireAddonPlan(addon, current.plan, current.pendingChange);
    const [n] = await tx<
      { n: number }[]
    >`select count(*)::int as n from organisation_subscription_addons where tenant_id = ${t.tenantId} and addon = 'lab_node' and status <> 'ended'`;
    if ((n?.n ?? 0) >= addon.maxQuantity) throw new HttpError(400, "addon_quantity", `at most ${addon.maxQuantity}`);
    const [made] = await tx<
      Row[]
    >`insert into organisation_subscription_addons (tenant_id, subscription_id, addon, status, unit_cents, interval, created_by)
      values (${t.tenantId}, ${sub.id}, 'lab_node', 'requested', ${addonUnit(addon, current.interval)}, ${current.interval}, ${t.userId}) returning *`;
    return made;
  });
  const ticket = await askTeam(deps, row!, sub.currency);
  return view({ ...row!, ticketId: ticket });
}

/** Asks the platform's team to set an ordered node up: a ticket as the person who ordered. */
async function askTeam(deps: RecurringDeps, row: Row, currency: string): Promise<string> {
  const [who] = await deps.sql<
    { name: string; accountId: string | null }[]
  >`select name, account_id from users where id = ${row.createdBy}`;
  const { id: ticket } = await fileTicket(
    { sql: deps.sql, mailer: deps.mailer, config: deps.config, log: deps.log },
    {
      tenantId: row.tenantId!,
      reporterAccountId: who?.accountId ?? null,
      reporterUserId: row.createdBy,
      reporterName: who?.name ?? "",
      queue: "platform",
      subject: "Academy lab node: set up a node of the organisation's own",
      category: "billing",
      priority: "normal",
      body:
        `Ordered: one lab node of the organisation's own, ${(row.unitCents / 100).toFixed(2)} ${currency.toUpperCase()} net per ${row.interval}. ` +
        "Set the server up and join it for this organisation (Operations → Lab → join token). Billing starts by itself once the node is connected.",
      context: { page: "/admin/plan", subscriptionAddon: row.id, addon: "lab_node" },
    },
  );
  await deps.sql`update organisation_subscription_addons set ticket_id = ${ticket} where id = ${row.id}`;
  return ticket;
}

/**
 * Cancels an add-on: not yet set up, it simply goes, and the team's ticket to set it up says so and
 * closes (left open, the team might set up a node for nothing);
 * running, it ends with the paid term (ADR 0412).
 */
export async function cancelRecurringAddon(
  deps: RecurringDeps,
  t: { tenantId: string; userId?: string | null; accountId?: string | null },
  id: string,
): Promise<RecurringAddonView> {
  const [r] = await deps.sql<
    Row[]
  >`select * from organisation_subscription_addons where id = ${id} and tenant_id = ${t.tenantId}`;
  if (!r) throw notFound("add-on");
  if (r.status === "requested") {
    const [gone] = await deps.sql<{ ticketId: string | null }[]>`
      update organisation_subscription_addons set status = 'ended', ended_at = now() where id = ${r.id} and status = 'requested' returning ticket_id`;
    if (gone?.ticketId) await withdrawTicket(deps, gone.ticketId, t);
  } else if (r.status === "active") {
    const [sub] = await deps.sql<
      { periodEnd: Date | null }[]
    >`select period_end from organisation_subscriptions where id = ${r.subscriptionId}`;
    await deps.sql`update organisation_subscription_addons set status = 'ending', ends_at = ${sub?.periodEnd ?? new Date()} where id = ${r.id} and status = 'active'`;
  }
  const [now] = await deps.sql<Row[]>`select * from organisation_subscription_addons where id = ${r.id}`;
  return view(now!);
}

/** The order behind a set-up ticket was withdrawn: a note from the one who withdrew it, and the ticket closes. */
async function withdrawTicket(
  deps: RecurringDeps,
  ticketId: string,
  by: { userId?: string | null; accountId?: string | null },
): Promise<void> {
  const userId = by.userId ?? null;
  const accountId = by.accountId ?? null;
  // The ticket is the console's (its ADR 0004): a line of the reporter's side, and it closes.
  const refs = await ticketRefs(deps.sql, [ticketId]);
  const status = refs[ticketId]?.status;
  if (!status || status === "resolved" || status === "closed") return;
  await noteTicket(deps.sql, ticketId, {
    body: "The order was withdrawn before the node was set up: no lab node is needed any more. Nothing was charged.",
    authorAccountId: accountId,
    authorUserId: userId,
    close: true,
  });
}

/** A confirmed cancellation also closes its setup ticket, including one created just after the change. */
async function closeCancelledTickets(deps: RecurringDeps) {
  const rows = await deps.sql<
    { id: string; ticketId: string }[]
  >`select id, ticket_id from organisation_subscription_addons
    where close_setup_ticket and ticket_id is not null order by ended_at limit 30`;
  for (const row of rows) {
    try {
      await withdrawTicket(deps, row.ticketId, {});
      await deps.sql`update organisation_subscription_addons set close_setup_ticket = false where id = ${row.id}`;
    } catch (err) {
      deps.log.error({ err, subscriptionAddon: row.id }, "could not close the cancelled setup ticket");
    }
  }
}

/** A cancelled add-on that hasn't ended yet goes on. */
export async function keepRecurringAddon(
  deps: RecurringDeps,
  t: { tenantId: string },
  id: string,
): Promise<RecurringAddonView> {
  const [r] = await deps.sql.begin(async (tx) => {
    const [sub] = await tx<
      (OrgSubRow & { addon: Row["addon"] })[]
    >`select s.*, a.addon from organisation_subscriptions s
      join organisation_subscription_addons a on a.subscription_id = s.id
      where a.id = ${id} and a.tenant_id = ${t.tenantId} and a.status = 'ending' for update of s`;
    if (!sub) return [];
    const addon = (await addonCatalogue(tx)).find((a) => a.key === sub.addon);
    if (!addon) throw new HttpError(409, "addon_unavailable", "this add-on is unavailable");
    requireAddonPlan(addon, sub.plan, sub.pendingChange);
    return tx<Row[]>`update organisation_subscription_addons set status = 'active', ends_at = null
      where id = ${id} and tenant_id = ${t.tenantId} and status = 'ending' and stripe_item_id is not null returning *`;
  });
  if (!r) {
    // Unknown here (another organisation's, or none) is 404, as for cancelling; only a known one in the
    // wrong state is 409.
    const [known] =
      await deps.sql`select 1 from organisation_subscription_addons where id = ${id} and tenant_id = ${t.tenantId}`;
    if (!known) throw new HttpError(404, "not_found", "no such add-on");
    throw new HttpError(409, "addon_not_ending", "this add-on isn't ending");
  }
  return view(r);
}

/** Puts a connected node's item on the subscription (row locked with the subscription, like every change). */
async function activate(deps: RecurringDeps, r: Row, nodeId: string): Promise<void> {
  const cfg = deps.config.stripe;
  if (!cfg) return;
  await deps.sql.begin(async (tx) => {
    const [sub] = await tx<
      OrgSubRow[]
    >`select * from organisation_subscriptions where id = ${r.subscriptionId} for update`;
    const [still] = await tx<
      Row[]
    >`select * from organisation_subscription_addons where id = ${r.id} and status = 'requested' for update`;
    if (!sub || !still || !sub.subscriptionId || !LIVE.includes(sub.status)) return null;
    const addon = (await addonCatalogue(tx)).find((a) => a.key === r.addon)!;
    if (sub.pendingChange?.cancelAddons?.some((a) => a.id === r.id)) return null;
    requireAddonPlan(addon, sub.plan, sub.pendingChange);
    const unit = addonUnit(addon, sub.interval);
    const item = await offerStripe(
      cfg,
      "POST",
      "subscription_items",
      {
        subscription: sub.subscriptionId,
        quantity: 1,
        proration_behavior: "always_invoice",
        metadata: { academy_addon_item: r.id },
        price_data: {
          currency: sub.currency,
          unit_amount: unit,
          recurring: { interval: sub.interval },
          product: await ensureProduct(cfg, addonProductOf(r.addon)),
          ...(cfg.automaticTax ? { tax_behavior: "exclusive" } : {}),
        },
      },
      `addon-item-${r.id}`,
    );
    await tx`update organisation_subscription_addons set status = 'active', stripe_item_id = ${String(item.id)}, lab_node_id = ${nodeId}, unit_cents = ${unit},
      interval = ${sub.interval}, active_from = now() where id = ${r.id}`;
    // Keep the new item and the following phase under the same subscription lock.
    const pending = sub.pendingChange;
    if (pending)
      await reconcileOrg(tx, sub, deps, {
        change: {
          plan: pending.plan,
          interval: pending.interval,
          extraPacks: pending.extraPacks,
          atPeriodEnd: true,
          cancelAddons: pending.cancelAddons?.map((a) => a.id),
        },
      });
  });
}

/** Ends the item of a cancelled add-on shortly before the term renews, without credit. */
async function finish(deps: RecurringDeps, r: Row): Promise<void> {
  const cfg = deps.config.stripe;
  if (!cfg) return;
  await deps.sql.begin(async (tx) => {
    const [sub] = await tx`select id from organisation_subscriptions where id = ${r.subscriptionId} for update`;
    const [still] = await tx<
      Row[]
    >`select * from organisation_subscription_addons where id = ${r.id} and status = 'ending' for update`;
    if (!sub || !still) return;
    if (still.stripeItemId)
      await offerStripe(cfg, "DELETE", `subscription_items/${encoded(still.stripeItemId)}`, {
        proration_behavior: "none",
      });
    await tx`update organisation_subscription_addons set status = 'ended', ended_at = now() where id = ${r.id}`;
  });
}

/**
 * Every minute: nodes of an organisation that connected since it ordered start their billing, and
 * cancelled add-ons whose term ends within a day lose their item before Stripe renews.
 */
export async function sweepRecurringAddons(deps: RecurringDeps): Promise<void> {
  if (!deps.config.stripe) return;
  await closeCancelledTickets(deps);
  // Nodes ordered with a plan (ADR 0419): the team hears of them once that plan is paid.
  const booked = await deps.sql<
    (Row & { currency: string })[]
  >`select a.*, s.currency from organisation_subscription_addons a
    join organisation_subscriptions s on s.id = a.subscription_id
    where a.status = 'requested' and a.ticket_id is null and a.tenant_id is not null and s.status = any(${LIVE}) order by a.requested_at limit 20`;
  for (const r of booked) {
    try {
      await askTeam(deps, r, r.currency);
    } catch (err) {
      deps.log.error({ err, subscriptionAddon: r.id }, "lab node ticket failed");
    }
  }
  const waiting = await deps.sql<
    Row[]
  >`select * from organisation_subscription_addons where status = 'requested' and addon = 'lab_node' order by requested_at`;
  for (const r of waiting) {
    // A node of the organisation's own pool, connected and not yet billed.
    const [node] = await deps.sql<
      { id: string }[]
    >`select n.id from lab_nodes n where n.tenant_id = ${r.tenantId} and n.status = 'active'
      and not exists (select 1 from organisation_subscription_addons a where a.lab_node_id = n.id and a.status in ('active', 'ending')) order by n.created_at limit 1`;
    if (!node) continue;
    try {
      await activate(deps, r, node.id);
    } catch (err) {
      deps.log.error({ err, subscriptionAddon: r.id }, "add-on activation failed");
    }
  }
  const due = await deps.sql<
    Row[]
  >`select * from organisation_subscription_addons where status = 'ending' and ends_at < now() + interval '1 day'`;
  for (const r of due) {
    try {
      await finish(deps, r);
    } catch (err) {
      deps.log.error({ err, subscriptionAddon: r.id }, "add-on end failed");
    }
  }
}
