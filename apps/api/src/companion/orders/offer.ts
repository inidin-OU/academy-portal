/** What a person may order and how they pay: points, money or their organisation (ADR 0148, 0166). */
import { proCourseCents, orderSizes, type CourseOfferView } from "@academy/contracts";
import { operatorSettings } from "../../operator/operator.js";
import type { Config } from "../../config.js";
import type { Sql } from "../../db/client.js";
import { premiumActive } from "../../auth/premium.js";
import { platformStripe } from "../../premium/subscriptions.js";
import { vatOfPlatform } from "../../payments/vat-note.js";
import { memberMonthLeft, orgCourseSettings } from "../../commons/org-courses.js";
import { featuresForOffer } from "../features.js";
import { balanceOf, coursePricing, grantMonth } from "./points.js";

/**
 * Who may order and how: the platform's own learners (an account, external in this organisation)
 * with Pro pay in points, without Pro with money; members of an organisation order at it when it
 * offers courses on request, within its limit a month (ADR 0166), and it pays.
 */
export async function offerFor(
  sql: Sql,
  config: Config,
  user: { tid: string; sub: string; acc?: string },
): Promise<CourseOfferView & { accountId: string | null }> {
  const prices = await coursePricing(sql);
  const sizes = orderSizes.map((size) => ({
    size,
    points: prices.sizes[size].points,
    cents: prices.sizes[size].cents,
    listCents: prices.sizes[size].cents,
  }));
  const [u] = await sql<
    { external: boolean }[]
  >`select external from users where id = ${user.sub} and tenant_id = ${user.tid}`;
  // The platform sells it: its Stripe Tax decides what the price says about VAT (ADR 0287).
  const base = {
    balance: null,
    money: false,
    discountPercent: null,
    currency: "EUR" as const,
    vat: vatOfPlatform(config),
    features: [] as CourseOfferView["features"],
  };
  const none = (reason: CourseOfferView["reason"], month: CourseOfferView["month"] = null) => ({
    pay: "none" as const,
    reason,
    sizes,
    ...base,
    month,
    accountId: null,
  });
  if (!u) return none("organisation");
  // In a single instance every learner is the organisation's, also those who came through its public pages (ADR 0269).
  const single = (await operatorSettings(sql)).operationMode === "single";
  if (!u.external || !user.acc || single) {
    const settings = await orgCourseSettings(sql, user.tid);
    if (!settings.requests) return none("organisation");
    const left = await memberMonthLeft(sql, settings, user.tid, user.sub);
    const month = left === null ? null : { left, limit: settings.perPersonMonth! };
    if (left === 0) return none("month_limit", month);
    return { pay: "organisation", reason: null, sizes, ...base, month, accountId: user.acc ?? null };
  }
  if (await premiumActive(sql, user.acc)) {
    await grantMonth(sql, user.acc);
    const pro = sizes.map((s) => ({ ...s, cents: proCourseCents(s.listCents, prices.discountPercent) }));
    return {
      pay: "points",
      reason: null,
      sizes: pro,
      ...base,
      balance: await balanceOf(sql, user.acc),
      money: !!platformStripe(config),
      discountPercent: prices.discountPercent,
      month: null,
      accountId: user.acc,
      features: await featuresForOffer(sql, true, prices.discountPercent),
    };
  }
  if (!platformStripe(config)) return none("unavailable");
  return {
    pay: "money",
    reason: null,
    sizes,
    ...base,
    month: null,
    accountId: user.acc,
    features: await featuresForOffer(sql, false, prices.discountPercent),
  };
}
