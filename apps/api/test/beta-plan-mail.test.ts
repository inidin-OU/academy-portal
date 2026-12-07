import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sweepBetaPlanEnds } from "../src/billing/beta-plans.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { addDays, localDay, localTimeOn } from "../src/time/calendar.js";
import { platformTimeZone } from "../src/time/platform-zone.js";
import { createTestApp, signup, type TestContext } from "./helpers.js";

// The end of a beta plan, mailed (ADR 0408): when set or moved, and once more a week before.
let ctx: TestContext;
let mailer: MemoryMailer;
beforeAll(async () => {
  ctx = await createTestApp();
  mailer = ctx.services.mailer as MemoryMailer;
});
afterAll(async () => {
  await ctx.close();
});

const sql = () => ctx.services.sql;
const log = { error: () => {} };
/**
 * One moment for the whole file (ADR 0518): days set and days swept are counted from the same midnight, the
 * organisation's, in its zone (the platform zone for an organisation made here; ADR 0535, stage 2), never UTC's.
 */
const T0 = new Date();
// fixed clock: days counted from one fixed moment, T0
const day = (offset: number, from = T0) => addDays(localDay(platformTimeZone(), from), offset);
const sweep = (now = T0) => sweepBetaPlanEnds({ sql: sql(), mailer, webUrl: "https://academy.example.test" }, log, now);
const mails = (to: string) => mailer.sent.filter((m) => m.to === to && /beta plan/.test(m.subject));

describe("the end of beta plans", () => {
  it("is mailed to who runs the finances when set or moved, once more a week before, and never twice", async () => {
    const org = await signup(ctx.app);
    const owner = org.user.email;
    const tenant = org.user.tenantId;
    await sql()`insert into organisation_plans (tenant_id, plan, note, beta) values (${tenant}, 'enterprise', 'Closed beta', true)`;
    // No end yet: nothing to say.
    await sweep();
    expect(mails(owner)).toHaveLength(0);

    await sql()`update organisation_plans set until = ${day(20)} where tenant_id = ${tenant}`;
    await sweep();
    expect(mails(owner)).toHaveLength(1);
    const first = mails(owner)[0]!;
    expect(first.subject).toContain("your beta plan ends on");
    expect(first.text).toContain("Enterprise");
    expect(first.text).toContain("https://academy.example.test/admin/plan");
    await sweep();
    expect(mails(owner)).toHaveLength(1);

    // Moved: announced again.
    await sql()`update organisation_plans set until = ${day(30)} where tenant_id = ${tenant}`;
    await sweep();
    expect(mails(owner)).toHaveLength(2);

    // A week before: the reminder, once.
    // Noon of the organisation's day 25 days on: no change of time can move it to another day.
    const later = localTimeOn(platformTimeZone(), day(25), 12);
    await sweep(later);
    expect(mails(owner)).toHaveLength(3);
    expect(mails(owner)[2]!.subject).toContain("ends in 5 days");
    await sweep(later);
    expect(mails(owner)).toHaveLength(3);
  });

  it("is announced once, without a reminder, when the end is already within the week", async () => {
    const org = await signup(ctx.app);
    await sql()`insert into organisation_plans (tenant_id, plan, until, note, beta) values (${org.user.tenantId}, 'business', ${day(3)}, 'Closed beta', true)`;
    await sweep();
    await sweep();
    expect(mails(org.user.email)).toHaveLength(1);
    expect(mails(org.user.email)[0]!.text).toContain("Business");
  });

  it("is not mailed for plans set by hand, nor to organisations that booked their own plan", async () => {
    const byHand = await signup(ctx.app);
    await sql()`insert into organisation_plans (tenant_id, plan, until, note) values (${byHand.user.tenantId}, 'business', ${day(10)}, 'Contract')`;
    const booked = await signup(ctx.app);
    await sql()`insert into organisation_plans (tenant_id, plan, until, note, beta) values (${booked.user.tenantId}, 'enterprise', ${day(10)}, 'Closed beta', true)`;
    await sql()`insert into organisation_subscriptions (tenant_id, plan, interval, amount_cents, currency, status) values (${booked.user.tenantId}, 'pro', 'month', 11900, 'eur', 'active')`;
    await sweep();
    expect(mails(byHand.user.email)).toHaveLength(0);
    expect(mails(booked.user.email)).toHaveLength(0);
    // Marked all the same: no mail later either.
    expect(
      (await sql()`select end_announced_for from organisation_plans where tenant_id = ${booked.user.tenantId}`)[0]!
        .endAnnouncedFor,
    ).not.toBeNull();
  });
});
