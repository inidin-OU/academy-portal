// Pins Pro's Checkout and reading it back (premium/subscriptions.ts startCheckout and reconcile) as they are before
// they are cut into steps: another choice closes the open Checkout first, a lost Checkout answer is made again under
// its key, withdrawing before paying closes the Checkout, and a price Stripe has that isn't the row's fails the sync.
// The Stripe double and the console's writes are in premium-subscriptions-fixtures.ts.
import { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PremiumView } from "@academy/contracts";
import { refresh } from "../src/premium/subscriptions.js";
import { createTestApp, type TestContext } from "./helpers.js";
import { SECRET, sessionOf, TERMS, premiumFixtures } from "./premium-subscriptions-fixtures.js";

let ctx: TestContext, stripe: Server;
let before: { monthCents: number; yearCents: number | null; trialDays: number; termsUrl: string | null } | undefined;
const { sessions, subs, fakeStripe, complete, call, learner, setPremium } = premiumFixtures(() => ctx);

beforeAll(async () => {
  stripe = fakeStripe();
  await new Promise<void>((r) => stripe.listen(0, "127.0.0.1", r));
  ctx = await createTestApp({
    webUrl: "https://academy.example.test",
    stripe: {
      secretKey: "sk_test_premium_pin",
      webhookSecret: SECRET,
      apiUrl: `http://127.0.0.1:${(stripe.address() as AddressInfo).port}`,
      automaticTax: false,
      invoices: false,
    },
  });
  // Pro's settings are the platform's: the files after this one in its worker get them back as they were.
  [before] = await ctx.services.sql<
    NonNullable<typeof before>[]
  >`select month_cents, year_cents, trial_days, terms_url from premium_settings`;
  await setPremium({ monthCents: 2490, yearCents: 25900, trialDays: 0, termsUrl: TERMS });
}, 120000);
afterAll(async () => {
  if (before) await setPremium(before);
  await ctx?.close();
  stripe?.close();
});

const deps = () => ({ sql: ctx.services.sql, config: ctx.config });
const rowOf = async (checkoutId: string) =>
  (
    await ctx.services.sql<
      {
        id: string;
        status: string;
        checkoutId: string | null;
        checkoutUrl: string | null;
        checkoutRequest: Record<string, unknown>;
        syncError: boolean;
      }[]
    >`select id, status, checkout_id, checkout_url, checkout_request, sync_error from premium_subscriptions where checkout_id = ${checkoutId}`
  )[0]!;
const checkout = async (u: Awaited<ReturnType<typeof learner>>, interval: "month" | "year") => {
  const r = await call(u, "POST", "/v1/premium/checkout", { interval, acceptTerms: true });
  expect(r.statusCode, r.body).toBe(200);
  return r.json().url as string;
};

describe("Pro's Checkout, read back", () => {
  it("closes the open Checkout of another choice before it opens the new one", async () => {
    const u = await learner();
    const month = sessionOf(await checkout(u, "month"));
    const year = sessionOf(await checkout(u, "year"));
    expect(year).not.toBe(month);
    expect(sessions.get(month)!.status).toBe("expired");
    expect((await rowOf(month)).status).toBe("expired");
    expect(sessions.get(year)!.form).toMatchObject({
      mode: "subscription",
      "line_items[0][price_data][unit_amount]": "25900",
      "line_items[0][price_data][recurring][interval]": "year",
      "subscription_data[metadata][academy_premium]": (await rowOf(year)).id,
    });
    // No trial days set: no trial.
    expect(sessions.get(year)!.form["subscription_data[trial_end]"]).toBeUndefined();
  });

  it("makes a Checkout whose answer was lost again under its key, and closes it when the learner withdraws", async () => {
    const u = await learner();
    const url = await checkout(u, "month");
    const sid = sessionOf(url);
    const { id } = await rowOf(sid);
    await ctx.services.sql`update premium_subscriptions set checkout_id = null, checkout_url = null where id = ${id}`;
    expect(await refresh(deps(), id)).toEqual({ url, refundedCents: 0 });
    expect(await rowOf(sid)).toMatchObject({ id, status: "pending", checkoutUrl: url });
    expect(Object.keys((await rowOf(sid)).checkoutRequest).length).toBeGreaterThan(0);

    expect(await refresh(deps(), id, { withdraw: true })).toEqual({ url: null, refundedCents: 0 });
    expect(sessions.get(sid)!.status).toBe("expired");
    expect(await rowOf(sid)).toMatchObject({ status: "withdrawn", checkoutUrl: null });
    expect((await rowOf(sid)).checkoutRequest).toEqual({});
  });

  it("reads the cached Stripe account once and refuses a mismatch before changing the checkout", async () => {
    const u = await learner();
    const sid = sessionOf(await checkout(u, "month"));
    const { id } = await rowOf(sid);
    await ctx.services.sql`update premium_subscriptions set stripe_account = 'acct_previous' where id = ${id}`;
    // Checkout has populated the account cache. Each lookup reads its key from the Stripe configuration.
    const stripe = ctx.config.stripe!;
    let reads = 0;
    const config = {
      ...ctx.config,
      stripe: {
        ...stripe,
        get secretKey() {
          reads++;
          return stripe.secretKey;
        },
      },
    };
    await expect(refresh({ sql: ctx.services.sql, config }, id, { withdraw: true })).rejects.toMatchObject({
      status: 409,
      message: "Stripe account changed",
    });
    expect(reads).toBe(1);
    expect(sessions.get(sid)!.status).toBe("open");
  });

  it("fails the sync when Stripe's price isn't the row's, and marks the row", async () => {
    const u = await learner();
    const sid = sessionOf(await checkout(u, "month"));
    const subId = complete(sid);
    const v = (await call(u, "POST", "/v1/premium/sync")).json() as PremiumView;
    expect(v.subscription).toMatchObject({ status: "active", interval: "month", amountCents: 2490 });
    subs.get(subId)!.items.data[0].price.unit_amount = 1;
    const r = await call(u, "POST", "/v1/premium/sync");
    expect(r.statusCode).toBe(502);
    expect(r.json().error).toBe("premium_stripe_failed");
    expect((await rowOf(sid)).syncError).toBe(true);
  });
});
