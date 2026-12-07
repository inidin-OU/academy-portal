// Pins a declaration about Pro (terminations/routes.ts `declare`) as it is before it is cut into steps: with only an
// ended subscription it is "already_ended", recorded without review and without a mail; a withdrawal after the 14
// days is "late_withdrawal", waits for review, leaves the subscription running and is confirmed by email.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, PremiumTerminationReceipt } from "@academy/contracts";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { bearer, createTestApp, operatorSession, uniqueSlug, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 120000);
afterAll(async () => {
  await ctx.close();
});

const mails = () => ctx.services.mailer as MemoryMailer;
const declare = (who: AuthResponse, payload: Record<string, unknown>) =>
  ctx.app.inject({ method: "POST", url: "/v1/contracts/terminate", headers: bearer(who.token), payload });

/** A platform account with one Pro subscription in `status`, started `daysAgo` days ago. */
async function subscriber(status: "ended" | "active", daysAgo: number) {
  const email = `${uniqueSlug("pro")}@pin.test`;
  const session = await operatorSession(ctx, email);
  const [a] = await ctx.services.sql<{ id: string }[]>`select id from accounts where email = ${email}`;
  const [s] = await ctx.services.sql<{ id: string }[]>`
    insert into premium_subscriptions (account_id, interval, amount_cents, currency, status, terms_url, terms_accepted_at, started_at)
    values (${a!.id}, 'month', 2490, 'eur', ${status}, 'https://example.com/pro-terms', now(), now() - make_interval(days => ${daysAgo}))
    returning id`;
  return { email, session, subscriptionId: s!.id };
}

const recorded = async (email: string) =>
  (
    await ctx.services.sql<
      { outcome: string; needsReview: boolean; subscriptionId: string | null; effectiveAt: Date | null }[]
    >`select outcome, needs_review, subscription_id, effective_at from premium_terminations where email = ${email}`
  )[0];

describe("a declaration about Pro (pins before the split of declare)", () => {
  it("with only an ended subscription: already ended, no review, no mail", async () => {
    const p = await subscriber("ended", 40);
    const before = mails().last(p.email);
    const res = await declare(p.session, { kind: "withdraw" });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<PremiumTerminationReceipt>()).toMatchObject({
      kind: "withdraw",
      contract: "premium",
      outcome: "already_ended",
      effectiveAt: null,
      refundedCents: 0,
      currency: null,
      review: false,
    });
    expect(await recorded(p.email)).toMatchObject({
      outcome: "already_ended",
      needsReview: false,
      subscriptionId: null,
      effectiveAt: null,
    });
    expect(mails().last(p.email)).toBe(before);
  });

  it("a withdrawal after the 14 days: late, waits for review, the subscription runs on, confirmed by email", async () => {
    const p = await subscriber("active", 30);
    const before = mails().last(p.email);
    const res = await declare(p.session, { kind: "withdraw", reference: "Pro" });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<PremiumTerminationReceipt>()).toMatchObject({
      outcome: "late_withdrawal",
      effectiveAt: null,
      refundedCents: 0,
      currency: "eur",
      review: true,
    });
    expect(await recorded(p.email)).toMatchObject({
      outcome: "late_withdrawal",
      needsReview: true,
      subscriptionId: p.subscriptionId,
      effectiveAt: null,
    });
    const [sub] = await ctx.services.sql<
      { status: string }[]
    >`select status from premium_subscriptions where id = ${p.subscriptionId}`;
    expect(sub!.status).toBe("active");
    const mail = mails().last(p.email);
    expect(mail).not.toBe(before);
    expect(mail!.subject).toContain("Pro");
  });
});
