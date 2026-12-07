/** The learner's Premium routes: reading and booking it, and changing or cancelling the subscription. */
import { operatorSettings } from "../../operator/operator.js";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { PREMIUM_FEATURES, StartPremiumCheckout, RedeemVoucherRequest, type PremiumView } from "@academy/contracts";
import type { Mailer } from "../../mail/mailer.js";
import { accountIdOf } from "../../auth/accounts.js";
import type { Config } from "../../config.js";
import type { PlatformKms } from "../../crypto/kms.js";
import type { Sql } from "../../db/client.js";
import { forbidden, HttpError, parseBody } from "../../errors.js";
import {
  discountSubscription,
  platformCoupon,
  platformVoucherFor,
  recordRedemption,
  subscriptionDiscounted,
  voucherOnSubscription,
} from "../../payments/platform-vouchers.js";
import { aiDailyLimit, premiumUntil } from "../../auth/premium.js";
import {
  currentSubscription,
  platformStripe,
  premiumSettings,
  refresh,
  startCheckout,
  subscriptionView,
  trialAvailable,
} from "../../premium/subscriptions.js";
import { StripeError } from "../../payments/stripe.js";
import { vatOfPlatform } from "../../payments/vat-note.js";

/**
 * Premium for the platform's free learners (ADR 0087): booking, the subscription and cancelling it.
 * Who gets Premium by hand, the prices and the platform's DeepL key are set in the admin console (ADR 0264).
 */
export async function premiumRoutes(
  app: FastifyInstance,
  { sql, config, mailer }: { sql: Sql; config: Config; kms: PlatformKms; mailer: Mailer },
) {
  // Cancelling and withdrawing without signing in is modules/terminations (ADR 0092, ADR 0277).
  const ctx = premiumContext(app, { sql, config, mailer });
  registerOwnPremium(app, ctx);
  registerPremiumChanges(app, ctx);
}

type PremiumContext = ReturnType<typeof premiumContext>;

/** The learner's own Premium: the shared helpers of its routes, built once per registration. */
function premiumContext(app: FastifyInstance, { sql, config, mailer }: { sql: Sql; config: Config; mailer: Mailer }) {
  const own = { preHandler: [app.authenticateAccount] };
  const accountOf = async (req: FastifyRequest) => {
    const id = await accountIdOf(sql, req.user);
    if (!id) throw forbidden();
    const [a] = await sql<
      { id: string; email: string; locale: string | null; tenantId: string | null }[]
    >`select id, email, locale, tenant_id from accounts where id = ${id}`;
    if (!a) throw forbidden();
    return a;
  };
  const view = async (accountId: string, eligible: boolean): Promise<PremiumView> => {
    const s = await premiumSettings(sql, config),
      p = await premiumUntil(sql, accountId),
      sub = await currentSubscription(sql, accountId);
    const prices = [
      { interval: "month" as const, amountCents: s.monthCents, currency: s.currency },
      ...(s.yearCents ? [{ interval: "year" as const, amountCents: s.yearCents, currency: s.currency }] : []),
    ];
    return {
      available: eligible && !!platformStripe(config) && !!s.termsUrl,
      eligible,
      features: [...PREMIUM_FEATURES],
      prices,
      trialDays: s.trialDays,
      trialAvailable: s.trialDays > 0 && (await trialAvailable(sql, accountId)),
      termsUrl: s.termsUrl,
      dailyRequests: await aiDailyLimit(sql),
      active: p.active,
      source: p.source,
      until: p.until,
      subscription:
        sub && sub.status !== "pending"
          ? subscriptionView(sub, await voucherOnSubscription(sql, "premium", sub.id))
          : null,
      vat: vatOfPlatform(config),
    };
  };
  /** Stripe failures name no detail to the learner; the log has it. */
  const stripeCall = async <T>(req: FastifyRequest, run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (err) {
      if (err instanceof StripeError) {
        req.log.error({ err }, "premium stripe call failed");
        throw new HttpError(502, "premium_stripe_failed", "Stripe didn't answer as expected; try again in a moment");
      }
      throw err;
    }
  };
  // A single instance has no free learners (ADR 0269): everyone learns in its organisation, which gives them its functions.
  const eligible = async (a: { tenantId: string | null }) =>
    a.tenantId === null && (await operatorSettings(sql)).operationMode !== "single";
  const eligibleAccount = async (req: FastifyRequest) => {
    const a = await accountOf(req);
    if (!(await eligible(a)))
      throw new HttpError(403, "premium_not_eligible", "members of an organisation get these functions from it");
    return a;
  };
  const live = async (a: Awaited<ReturnType<typeof accountOf>>) => {
    const sub = await currentSubscription(sql, a.id);
    if (!sub || sub.status === "pending")
      throw new HttpError(409, "premium_not_subscribed", "there is no subscription to change");
    return { a, sub };
  };
  return { sql, config, mailer, own, accountOf, view, stripeCall, eligible, eligibleAccount, live };
}

/** Reading Premium, booking it and reading the purchase back. */
function registerOwnPremium(app: FastifyInstance, ctx: PremiumContext) {
  const { sql, config, mailer, own, accountOf, view, stripeCall, eligible, eligibleAccount } = ctx;
  app.get("/v1/premium", own, async (req) => {
    const a = await accountOf(req);
    return view(a.id, await eligible(a));
  });
  app.post("/v1/premium/checkout", own, async (req) => {
    const { interval, voucher } = parseBody(StartPremiumCheckout, req.body);
    const a = await eligibleAccount(req);
    if ((await premiumUntil(sql, a.id)).source === "manual")
      throw new HttpError(409, "premium_subscribed", "you already have Pro");
    return { url: await stripeCall(req, () => startCheckout({ sql, config, mailer }, a, interval, voucher)) };
  });
  /** After returning from Stripe, and on "check again": reads the newest purchase back. */
  app.post("/v1/premium/sync", own, async (req) => {
    const a = await eligibleAccount(req),
      sub = await currentSubscription(sql, a.id);
    if (sub) await stripeCall(req, () => refresh({ sql, config, mailer }, sub.id));
    return view(a.id, true);
  });
}

/** Changing the running subscription: cancelling, resuming, a voucher and Stripe's portal. */
function registerPremiumChanges(app: FastifyInstance, ctx: PremiumContext) {
  const { sql, config, mailer, own, view, stripeCall, accountOf, eligibleAccount, live } = ctx;
  /** Ends at the end of the paid period (or the trial): nothing more is charged. */
  app.post("/v1/premium/cancel", own, async (req) => {
    const { a, sub } = await live(await eligibleAccount(req));
    await stripeCall(req, () => refresh({ sql, config, mailer }, sub.id, { cancel: true }));
    return view(a.id, true);
  });
  app.post("/v1/premium/resume", own, async (req) => {
    const { a, sub } = await live(await eligibleAccount(req));
    await stripeCall(req, () => refresh({ sql, config, mailer }, sub.id, { resume: true }));
    return view(a.id, true);
  });
  /** A platform voucher on the running subscription (ADR 0222): it works from the next payment on. */
  app.post("/v1/premium/voucher", own, async (req) => {
    const { a, sub } = await live(await eligibleAccount(req));
    const { code } = parseBody(RedeemVoucherRequest, req.body);
    const cfg = platformStripe(config);
    if (!cfg || !sub.subscriptionId)
      throw new HttpError(409, "premium_not_subscribed", "there is no subscription to change");
    // The next payment: a Pro year turns monthly after its first year.
    const next = sub.interval === "year" && sub.thenMonthCents ? sub.thenMonthCents : sub.amountCents;
    const customer = { accountId: a.id, tenantId: null };
    const { voucher, discountCents } = await platformVoucherFor(sql, code, {
      kind: "premium",
      amountCents: next,
      currency: sub.currency,
      customer,
    });
    await stripeCall(req, async () => {
      if (await subscriptionDiscounted(cfg, sub.subscriptionId!))
        throw new HttpError(409, "voucher_active", "a voucher already applies to this subscription");
      await discountSubscription(cfg, sub.subscriptionId!, await platformCoupon(sql, cfg, voucher));
    });
    await recordRedemption(sql, {
      voucherId: voucher.id,
      kind: "premium",
      targetId: sub.id,
      customer,
      way: "later",
      discountCents,
    });
    await stripeCall(req, () => refresh({ sql, config, mailer }, sub.id));
    return view(a.id, true);
  });
  /** Stripe's portal: invoices, the card, cancelling. */
  app.post("/v1/premium/portal", own, async (req) => {
    const { sub } = await live(await accountOf(req));
    const r = await stripeCall(req, () => refresh({ sql, config, mailer }, sub.id, { portal: true }));
    return { url: r?.url ?? null };
  });
}
