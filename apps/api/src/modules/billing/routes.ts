/**
 * The organisation's plan routes under /v1/admin: the plan and its usage, buying, changing and cancelling it, its
 * voucher and the customer portal, and the add-ons bought once, asked for or running with the plan.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  ChangeOrganisationPlan,
  RequestAddon,
  StartAddonCheckout,
  StartOrganisationCheckout,
  RedeemVoucherRequest,
  type Locale,
  type OrganisationPlanView,
  type PlanOffer,
} from "@academy/contracts";
import { accountIdOf } from "../../auth/accounts.js";
import { requirePermission } from "../../auth/plugin.js";
import { effectivePlan, organisationUsage } from "../../billing/plans.js";
import { addonsFor, publishedAddons } from "../../billing/addons.js";
import { addonOrders, refreshAddonOrder, requestAddon, startAddonCheckout } from "../../billing/addon-orders.js";
import {
  cancelRecurringAddon,
  keepRecurringAddon,
  orderLabNode,
  recurringAddons,
} from "../../billing/recurring-addons.js";
import { z } from "zod";
import type { Mailer } from "../../mail/mailer.js";
import {
  currentOrgSubscription,
  orgSubscriptionView,
  planCoupon,
  refreshOrg,
  startOrgCheckout,
} from "../../billing/subscriptions.js";
import type { Config } from "../../config.js";
import type { Sql } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import {
  discountSubscription,
  platformVoucherFor,
  recordRedemption,
  subscriptionDiscounted,
  voucherOnSubscription,
} from "../../payments/platform-vouchers.js";
import { StripeError } from "../../payments/stripe.js";

/**
 * Plans for organisations (ADR 0098): the administrators see their plan and usage under
 * Administration → Plan and buy, change or cancel it. The platform's team sees every organisation's
 * plan and gives one by hand in the admin console (ADR 0264).
 */
export async function billingRoutes(
  app: FastifyInstance,
  { sql, config, mailer }: { sql: Sql; config: Config; mailer: Mailer },
) {
  const ctx = billingContext(app, { sql, config, mailer });
  registerPlanRoutes(app, ctx);
  registerPlanChanges(app, ctx);
  registerAddonRoutes(app, ctx);

  // ── The platform's team ──
}

type BillingContext = ReturnType<typeof billingContext>;

/** The shared helpers of the plan routes, built once per registration. */
function billingContext(app: FastifyInstance, { sql, config, mailer }: { sql: Sql; config: Config; mailer: Mailer }) {
  const deps = { sql, config, log: app.log };
  const addonDeps = { sql, config, mailer, log: app.log };
  const admins = { preHandler: [app.authenticate, requirePermission("manageFinance")] };

  const offers = async (): Promise<PlanOffer[]> => sql<
    PlanOffer[]
  >`select key, monthly_cents, yearly_cents, learners, extra_learners_cents, quotas
    from pricing_plans where published and key <> 'free' order by position`;
  /**
   * Whether the organisation may buy a plan of its own: not while the platform's team set one, except
   * a beta plan whose end is set (ADR 0408): then it chooses any plan, a smaller one too, or none (Free).
   */
  const mayChoose = (plan: Awaited<ReturnType<typeof effectivePlan>>) =>
    plan.source !== "manual" || (plan.beta && plan.until !== null);
  const view = async (tenantId: string): Promise<OrganisationPlanView> => {
    const plan = await effectivePlan(sql, tenantId),
      sub = await currentOrgSubscription(sql, tenantId),
      list = await offers();
    return {
      plan: plan.key,
      source: plan.source,
      enforced: plan.published,
      learners: plan.learners,
      extraPacks: plan.extraPacks,
      quotas: plan.quotas,
      until: plan.until,
      beta: plan.beta,
      usage: await organisationUsage(sql, tenantId),
      subscription:
        sub && sub.status !== "pending"
          ? orgSubscriptionView(sub, await voucherOnSubscription(sql, "organisation_plan", sub.id))
          : null,
      offers: list,
      canBuy: !!config.stripe && list.length > 0 && mayChoose(plan),
      addons: await addonsFor(sql, plan.key),
      catalogue: await publishedAddons(sql),
      addonOrders: await addonOrders(sql, tenantId),
      recurringAddons: await recurringAddons(sql, tenantId),
    };
  };
  /**
   * Stripe failures name no detail to the organisation; the log has it. Automatic tax switched on in
   * the console while Stripe Tax isn't set up (no head office) fails every Checkout: that is said as
   * such, since trying again won't help.
   */
  const stripeCall = async <T>(req: FastifyRequest, run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (err) {
      if (err instanceof StripeError) {
        req.log.error({ err }, "organisation plan stripe call failed");
        // Stripe names a missing tax setup only in its words, with no code of its own (ADR 0527).
        if (/head office|automatic tax|stripe tax/i.test(err.message))
          throw new HttpError(
            503,
            "payments_setup_incomplete",
            "payments can't be taken at the moment: the platform's tax settings at Stripe aren't complete",
          );
        throw new HttpError(502, "plan_stripe_failed", "Stripe didn't answer as expected; try again in a moment");
      }
      throw err;
    }
  };
  const live = async (tenantId: string) => {
    const sub = await currentOrgSubscription(sql, tenantId);
    if (!sub || sub.status === "pending")
      throw new HttpError(409, "plan_not_subscribed", "there is no subscription to change");
    return sub;
  };
  return { sql, config, deps, addonDeps, admins, mayChoose, view, stripeCall, live };
}

/** The plan, buying it and reading it back from Stripe. */
function registerPlanRoutes(app: FastifyInstance, ctx: BillingContext) {
  const { sql, deps, addonDeps, admins, mayChoose, view, stripeCall } = ctx;
  app.get("/v1/admin/plan", admins, (req) => view(req.user.tid));
  app.post("/v1/admin/plan/checkout", admins, async (req) => {
    const body = parseBody(StartOrganisationCheckout, req.body);
    if (!mayChoose(await effectivePlan(sql, req.user.tid)))
      throw new HttpError(409, "plan_manual", "the platform's team set this organisation's plan");
    const [u] = await sql<{ locale: Locale | null }[]>`select locale from users where id = ${req.user.sub}`;
    const accountId = await accountIdOf(sql, req.user);
    const url = await stripeCall(req, () =>
      startOrgCheckout(
        deps,
        { tenantId: req.user.tid, accountId, userId: req.user.sub, email: req.user.email, locale: u?.locale ?? null },
        {
          plan: body.plan,
          interval: body.interval,
          extraPacks: body.extraPacks ?? 0,
          addons: (body.addons ?? []).map((a) => ({ addon: a.addon, quantity: a.quantity ?? 1 })),
        },
        body.voucher,
      ),
    );
    return { url };
  });
  app.post("/v1/admin/plan/sync", admins, async (req) => {
    const sub = await currentOrgSubscription(sql, req.user.tid);
    if (sub) await stripeCall(req, () => refreshOrg(deps, sub.id));
    // Add-ons paid on the plan's Checkout (ADR 0419) are read back with it.
    const booked = sub?.checkoutId
      ? await sql<
          { id: string }[]
        >`select id from organisation_addon_orders where tenant_id = ${req.user.tid} and checkout_id = ${sub.checkoutId} and status in ('pending', 'paid')`
      : [];
    for (const o of booked) await stripeCall(req, () => refreshAddonOrder(addonDeps, o.id));
    return view(req.user.tid);
  });
}

/** Changing the running plan: another plan, cancelling, resuming, a voucher and Stripe's portal. */
function registerPlanChanges(app: FastifyInstance, ctx: BillingContext) {
  const { sql, config, deps, admins, view, stripeCall, live } = ctx;
  app.post("/v1/admin/plan/change", admins, async (req) => {
    const body = parseBody(ChangeOrganisationPlan, req.body),
      sub = await live(req.user.tid);
    await stripeCall(req, () =>
      refreshOrg(deps, sub.id, {
        change: { ...body, extraPacks: body.extraPacks ?? 0 },
      }),
    );
    return view(req.user.tid);
  });
  /** Withdraws a smaller plan chosen for the next term (ADR 0412): the plan goes on as it is. */
  app.post("/v1/admin/plan/change/withdraw", admins, async (req) => {
    const sub = await live(req.user.tid);
    await stripeCall(req, () => refreshOrg(deps, sub.id, { withdrawChange: true }));
    return view(req.user.tid);
  });
  /** Ends with the paid period; nothing more is charged. Usage data stays. */
  app.post("/v1/admin/plan/cancel", admins, async (req) => {
    const sub = await live(req.user.tid);
    await stripeCall(req, () => refreshOrg(deps, sub.id, { cancel: true }));
    return view(req.user.tid);
  });
  app.post("/v1/admin/plan/resume", admins, async (req) => {
    const sub = await live(req.user.tid);
    await stripeCall(req, () => refreshOrg(deps, sub.id, { resume: true }));
    return view(req.user.tid);
  });
  /** A platform voucher on the running plan (ADR 0222): it works from the next payment on. */
  app.post("/v1/admin/plan/voucher", admins, async (req) => {
    const sub = await live(req.user.tid);
    const { code } = parseBody(RedeemVoucherRequest, req.body);
    const cfg = config.stripe;
    // Without Stripe the same answer as the plan's other ways.
    if (!cfg) throw new HttpError(409, "plan_unavailable", "the platform's Stripe account isn't connected");
    if (!sub.subscriptionId) throw new HttpError(409, "plan_not_subscribed", "there is no subscription to change");
    const customer = { accountId: null, tenantId: req.user.tid };
    const { voucher, discountCents } = await platformVoucherFor(sql, code, {
      kind: "organisation_plan",
      amountCents: sub.amountCents + (sub.extraCents ?? 0) * sub.extraPacks,
      currency: sub.currency,
      customer,
    });
    await stripeCall(req, async () => {
      if (await subscriptionDiscounted(cfg, sub.subscriptionId!))
        throw new HttpError(409, "voucher_active", "a voucher already applies to this subscription");
      await discountSubscription(cfg, sub.subscriptionId!, (active) =>
        planCoupon(sql, cfg, voucher, active.items?.data),
      );
    });
    await recordRedemption(sql, {
      voucherId: voucher.id,
      kind: "organisation_plan",
      targetId: sub.id,
      customer,
      way: "later",
      discountCents,
    });
    await stripeCall(req, () => refreshOrg(deps, sub.id));
    return view(req.user.tid);
  });
  app.post("/v1/admin/plan/portal", admins, async (req) => {
    const sub = await live(req.user.tid);
    return { url: (await stripeCall(req, () => refreshOrg(deps, sub.id, { portal: true })))?.url ?? null };
  });
}

/** Add-ons bought once, asked for or running with the plan. */
function registerAddonRoutes(app: FastifyInstance, ctx: BillingContext) {
  const { sql, addonDeps, admins, view, stripeCall } = ctx;

  // ── Add-ons bought once or asked for (ADR 0413) ──

  app.post("/v1/admin/addons/checkout", admins, async (req) => {
    const body = parseBody(StartAddonCheckout, req.body);
    const [u] = await sql<{ locale: Locale | null }[]>`select locale from users where id = ${req.user.sub}`;
    const url = await stripeCall(req, () =>
      startAddonCheckout(
        addonDeps,
        { tenantId: req.user.tid, userId: req.user.sub, email: req.user.email, locale: u?.locale ?? null },
        { addon: body.addon, quantity: body.quantity ?? 1 },
      ),
    );
    return { url };
  });
  /** After returning from Stripe: the open orders are read back at once (the webhook does it too). */
  app.post("/v1/admin/addons/sync", admins, async (req) => {
    const open = await sql<
      { id: string }[]
    >`select id from organisation_addon_orders where tenant_id = ${req.user.tid} and status in ('pending', 'paid') and checkout_id is not null`;
    for (const o of open) await stripeCall(req, () => refreshAddonOrder(addonDeps, o.id));
    return view(req.user.tid);
  });
  app.post("/v1/admin/addons/request", admins, async (req, reply) => {
    const body = parseBody(RequestAddon, req.body);
    return reply.status(201).send({
      order: await requestAddon(
        addonDeps,
        { tenantId: req.user.tid, userId: req.user.sub },
        { addon: body.addon, quantity: body.quantity ?? 1, message: body.message },
      ),
    });
  });

  // ── Recurring add-ons on the plan (ADR 0415): a lab node of the organisation's own ──

  app.post("/v1/admin/addons/lab-node", admins, async (req, reply) =>
    reply.status(201).send({ addon: await orderLabNode(addonDeps, { tenantId: req.user.tid, userId: req.user.sub }) }),
  );
  const addonId = z.object({ id: z.uuid() });
  app.post("/v1/admin/addons/recurring/:id/cancel", admins, async (req) => ({
    addon: await cancelRecurringAddon(
      addonDeps,
      { tenantId: req.user.tid, userId: req.user.sub, accountId: req.user.acc ?? null },
      addonId.parse(req.params).id,
    ),
  }));
  app.post("/v1/admin/addons/recurring/:id/keep", admins, async (req) => ({
    addon: await keepRecurringAddon(addonDeps, { tenantId: req.user.tid }, addonId.parse(req.params).id),
  }));
}
