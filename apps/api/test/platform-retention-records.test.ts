// Retention periods for the platform's data, continued (ADR 0324): accounting records kept in the locked archive
// when an account or organisation goes, and the AI usage, tickets and declarations. Its own file to keep
// platform-retention.test.ts small; fixtures in platform-retention-fixtures.ts.
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTenant } from "../src/db/client.js";
import { eraseAccount } from "../src/compliance/erase.js";
import { createTestApp, draftCourse, platformJobRunner, runPlatformJob, signup, type TestContext } from "./helpers.js";
import { months, days, retentionFixtures } from "./platform-retention-fixtures.js";

let ctx: TestContext;
const { sql, run } = retentionFixtures(() => ctx);

beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(async () => {
  await ctx.close();
});

describe("accounting records", () => {
  /** The same moment in Helsinki's year `y`, as a date. */
  const inYear = (y: number, monthDay: string) => new Date(`${y}-${monthDay}T12:00:00+02:00`);
  /**
   * This year in Helsinki, where the financial year ends, by the database's clock as the sweep reads it
   * (ADR 0518): on 31 December after 22:00 UTC Helsinki is already in the next year.
   */
  const currentYear = async () =>
    // fixed clock: the year the sweep sees, in Helsinki
    (
      (await sql()`select extract(year from now() at time zone 'Europe/Helsinki')::int as y`) as unknown as [
        { y: number },
      ]
    )[0].y;

  it("goes seven years after the end of its financial year, not before", async () => {
    const tag = randomUUID();
    // Seven years after the end of the financial year: what is dated before 1 January of (this year − 7) goes.
    const year = await currentYear();
    const goneYear = year - 8,
      keptYear = year - 7;
    const pay = (
      at: Date,
    ) => sql()`insert into platform_payments (stripe_id, kind, amount_cents, currency, status, occurred_at, description)
      values (${`pi_${randomUUID()}`}, 'premium', 990, 'eur', 'paid', ${at}, ${tag})`;
    await pay(inYear(goneYear, "12-30"));
    await pay(inYear(keptYear, "01-02"));
    await sql()`insert into accounting_archive (source, source_id, record, occurred_at, reason)
      values ('course_feature_orders', ${randomUUID()}, ${sql().json({ tag })}, ${inYear(goneYear, "06-01")}, 'account_erased'),
             ('course_feature_orders', ${randomUUID()}, ${sql().json({ tag })}, ${inYear(keptYear, "06-01")}, 'account_erased')`;
    await run();
    const left = await sql()<
      { occurredAt: Date }[]
    >`select occurred_at from platform_payments where description = ${tag}`;
    // fixed clock: dates the test set itself
    expect(left.map((r) => r.occurredAt.getUTCFullYear())).toEqual([keptYear]);
    const archived = await sql()<
      { occurredAt: Date }[]
    >`select occurred_at from accounting_archive where record ->> 'tag' = ${tag}`;
    // fixed clock: dates the test set itself
    expect(archived.map((r) => r.occurredAt.getUTCFullYear())).toEqual([keptYear]);
  });

  it("keeps a commission invoice while a ledger entry still points to it, so its month never looks open again", async () => {
    const goneYear = (await currentYear()) - 8;
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const { course } = await draftCourse(ctx.app, owner.token);
    // Collected by the platform: the entry is not settled at the provider and stays (ADR 0552).
    const [order] = await sql()<{ id: string }[]>`
      insert into orders (tenant_id, course_id, amount_cents, currency, status, paid_at, stripe_account)
      values (${tenantId}, ${course.id}, 4490, 'eur', 'paid', ${inYear(goneYear, "03-10")}, 'platform') returning id`;
    const invoice = async (monthDay: string) =>
      (
        await sql()<{ id: string }[]>`
          insert into marketplace_commission_invoices (tenant_id, month, number, gross_cents, tax_cents, rate_bps, currency, issued_at)
          values (${tenantId}, ${`${goneYear}-${monthDay.slice(0, 2)}-01`}::date, ${`C-${randomBytes(3).toString("hex")}`},
                  449, 0, 0, 'eur', ${inYear(goneYear, monthDay)}) returning id`
      )[0]!.id;
    const kept = await invoice("04-01");
    const alone = await invoice("05-01");
    const [entry] = await sql()<{ id: string }[]>`
      insert into marketplace_entries (tenant_id, order_id, kind, source_id, gross_cents, commission_cents, share_cents, currency, occurred_at, available_at, commission_invoice_id)
      values (${tenantId}, ${order!.id}, 'sale', ${`old:${randomUUID()}`}, 4490, 449, 4041, 'eur',
              ${inYear(goneYear, "03-10")}, ${inYear(goneYear, "03-10")}, ${kept}) returning id`;
    await run();
    const left = await sql()<{ id: string }[]>`
      select id from marketplace_commission_invoices where id in (${kept}, ${alone})`;
    expect(left.map((r) => r.id)).toEqual([kept]);
    const [still] = await sql()<{ invoice: string | null }[]>`
      select commission_invoice_id as invoice from marketplace_entries where id = ${entry!.id}`;
    expect(still?.invoice).toBe(kept);
  });

  it("keeps a commission invoice while a credit note names it", async () => {
    const goneYear = (await currentYear()) - 8;
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const invoice = async (monthDay: string, gross: number) =>
      (
        await sql()<{ id: string }[]>`
          insert into marketplace_commission_invoices (tenant_id, month, number, gross_cents, tax_cents, rate_bps, currency, issued_at)
          values (${tenantId}, ${`${goneYear}-${monthDay.slice(0, 2)}-01`}::date, ${`C-${randomBytes(3).toString("hex")}`},
                  ${gross}, 0, 0, 'eur', ${inYear(goneYear, monthDay)}) returning id`
      )[0]!.id;
    const named = await invoice("03-01", 100);
    const alone = await invoice("04-01", 100);
    const credit = await sql()<{ id: string }[]>`
      insert into marketplace_commission_invoices (tenant_id, month, number, gross_cents, tax_cents, rate_bps, currency, issued_at)
      values (${tenantId}, ${`${goneYear + 8}-01-01`}::date, ${`C-${randomBytes(3).toString("hex")}`}, -100, 0, 0, 'eur',
              ${inYear(goneYear + 8, "01-02")}) returning id`;
    await sql()`insert into marketplace_commission_credit_refs (credit_id, invoice_id) values (${credit[0]!.id}, ${named})`;
    await run();
    const left = await sql()<
      { id: string }[]
    >`select id from marketplace_commission_invoices where id in (${named}, ${alone})`;
    expect(left.map((r) => r.id)).toEqual([named]);
  });

  it("keeps an entry the platform paid out seven years from its payout, not from the sale", async () => {
    const year = await currentYear();
    const goneYear = year - 8,
      keptYear = year - 7;
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const { course } = await draftCourse(ctx.app, owner.token);
    const [order] = await sql()<{ id: string }[]>`
      insert into orders (tenant_id, course_id, amount_cents, currency, status, paid_at, stripe_account)
      values (${tenantId}, ${course.id}, 4490, 'eur', 'paid', ${inYear(goneYear, "02-01")}, 'platform') returning id`;
    /** A payout of a released run, paid at `paidAt` or failed. */
    const payout = async (status: "paid" | "failed", paidAt: Date | null) => {
      const [run] = await sql()<{ id: string }[]>`
        insert into marketplace_payout_runs (provider, status, cutoff, released_at)
        values ('manual', 'released', ${inYear(goneYear, "03-01")}, ${inYear(goneYear, "03-01")}) returning id`;
      const [p] = await sql()<{ id: string }[]>`
        insert into marketplace_payouts (run_id, tenant_id, amount_cents, currency, status, paid_at, created_at)
        values (${run!.id}, ${tenantId}, 4000, 'eur', ${status}, ${paidAt}, ${inYear(goneYear, "03-01")}) returning id`;
      return p!.id;
    };
    /** A sale the platform collected (not settled at the provider), in `payoutId` when given. */
    const entry = async (payoutId: string | null, source = `sale:${randomUUID()}`) =>
      (
        await sql()<{ id: string }[]>`
          insert into marketplace_entries (tenant_id, order_id, kind, source_id, gross_cents, share_cents, currency, occurred_at, available_at, payout_id)
          values (${tenantId}, ${order!.id}, 'sale', ${source}, 4490, 4000, 'eur', ${inYear(goneYear, "02-01")},
                  ${inYear(goneYear, "02-01")}, ${payoutId}) returning id`
      )[0]!.id;

    const paidEarly = await payout("paid", inYear(goneYear, "03-05"));
    const early = await entry(paidEarly);
    const paidLate = await payout("paid", inYear(keptYear, "01-10"));
    const late = await entry(paidLate);
    const never = await entry(null);
    // Failed, booked back and paid with a later payout: the later payment counts.
    const failed = await payout("failed", null);
    const rebooked = await entry(failed);
    const nextPaid = await payout("paid", inYear(keptYear, "02-10"));
    await entry(nextPaid, `payout_failed:${failed}`);
    const failedEarly = await payout("failed", null);
    const rebookedEarly = await entry(failedEarly);
    const nextEarly = await payout("paid", inYear(goneYear, "04-10"));
    await entry(nextEarly, `payout_failed:${failedEarly}`);
    // A payout of 0 owes nothing: done once its run was released (decided 03.12.2026).
    const zero = async (releasedAt: Date) => {
      const [run] = await sql()<{ id: string }[]>`
        insert into marketplace_payout_runs (provider, status, cutoff, released_at)
        values ('manual', 'released', ${releasedAt}, ${releasedAt}) returning id`;
      const [p] = await sql()<{ id: string }[]>`
        insert into marketplace_payouts (run_id, tenant_id, amount_cents, currency, status, created_at)
        values (${run!.id}, ${tenantId}, 0, 'eur', 'released', ${releasedAt}) returning id`;
      return p!.id;
    };
    const zeroEarly = await zero(inYear(goneYear, "05-01"));
    const nothingEarly = await entry(zeroEarly);
    const zeroLate = await zero(inYear(keptYear, "03-01"));
    const nothingLate = await entry(zeroLate);

    await run();
    const entries = await sql()<{ id: string }[]>`
      select id from marketplace_entries
      where id in (${early}, ${late}, ${never}, ${rebooked}, ${rebookedEarly}, ${nothingEarly}, ${nothingLate})`;
    expect(new Set(entries.map((e) => e.id))).toEqual(new Set([late, never, rebooked, nothingLate]));
    const payouts = await sql()<{ id: string }[]>`
      select id from marketplace_payouts
      where id in (${paidEarly}, ${paidLate}, ${failed}, ${failedEarly}, ${nextEarly}, ${zeroEarly}, ${zeroLate})`;
    // A payout goes with the entries it carried, never while one still names it.
    expect(new Set(payouts.map((p) => p.id))).toEqual(new Set([paidLate, failed, zeroLate]));
  });

  it("moves an erased account's paid orders to the archive, which the application role can't read", async () => {
    const email = `buyer-${randomBytes(4).toString("hex")}@learners.test`;
    const [a] = await sql()<
      { id: string }[]
    >`insert into accounts (email, name) values (${email}, 'Bea Buyer') returning id`;
    const home = await signup(ctx.app);
    const [course] = await sql()<{ id: string }[]>`
      insert into courses (tenant_id, slug, title, summary, created_by, owner_account_id) values (${home.user.tenantId}, ${`own-${randomUUID().slice(0, 8)}`}, 'Own course', '', ${home.user.id}, ${a!.id}) returning id`;
    const [order] = await sql()<
      { id: string }[]
    >`insert into course_feature_orders (account_id, course_id, pay, amount_cents, currency, status, paid_at)
      values (${a!.id}, ${course!.id}, 'money', 1690, 'eur', 'paid', now()) returning id`;
    await sql()`insert into course_feature_orders (account_id, course_id, pay, amount_cents, currency, status) values (${a!.id}, ${course!.id}, 'money', 990, 'eur', 'expired')`;
    await eraseAccount({ sql: sql(), store: ctx.services.store }, a!.id);
    expect(await sql()`select 1 from course_feature_orders where account_id = ${a!.id}`).toHaveLength(0);
    const kept = await sql()<
      { source: string; reason: string; record: { buyerEmail: string; amount_cents: number } }[]
    >`
      select source, reason, record from accounting_archive where source_id = ${order!.id}`;
    expect(kept).toEqual([
      {
        source: "course_feature_orders",
        reason: "account_erased",
        record: expect.objectContaining({ buyerEmail: email, amount_cents: 1690 }),
      },
    ]);
    expect(await sql()`select 1 from accounting_archive where account_id = ${a!.id}`).toHaveLength(1);
    // Locked: inside an organisation's transaction the archive can be added to, never read.
    const owner = await signup(ctx.app);
    await expect(
      withTenant(sql(), { tenantId: owner.user.tenantId }, (tx) => tx`select 1 from accounting_archive limit 1`),
    ).rejects.toMatchObject({ code: "42501" });
    await withTenant(
      sql(),
      { tenantId: owner.user.tenantId },
      (tx) => tx`
      insert into accounting_archive (source, source_id, record, occurred_at, reason) values ('orders', ${randomUUID()}, '{}', now(), 'organisation_erased')`,
    );
  });

  it("keeps an erased organisation's plan, add-on and order rows ten years, with no person in them", async () => {
    const tag = randomUUID();
    const sub = (at: Date) => sql()<
      { id: string }[]
    >`insert into organisation_subscriptions (tenant_id, plan, interval, amount_cents, currency, status, period_end, created_at, customer_id)
      values (null, 'pro', 'year', 199000, 'eur', 'ended', ${at}, ${at}, ${tag}) returning id`;
    const order = (
      at: Date,
    ) => sql()`insert into organisation_addon_orders (tenant_id, addon, quantity, amount_cents, status, created_at, paid_at, customer_id)
      values (null, 'factory_runs_25', 1, 5900, 'paid', ${at}, ${at}, ${tag})`;
    const year = await currentYear();
    // Ten years after the end of the financial year: what is dated before 1 January of (this year − 10) goes.
    const [gone] = await sub(inYear(year - 11, "12-30"));
    const [kept] = await sub(inYear(year - 10, "01-02"));
    await sql()`insert into organisation_subscription_addons (tenant_id, subscription_id, addon, status, unit_cents, interval, requested_at, ended_at)
      values (null, ${gone!.id}, 'lab_node', 'ended', 1000, 'year', ${inYear(year - 11, "06-01")}, ${inYear(year - 11, "12-01")})`;
    await order(inYear(year - 11, "12-30"));
    await order(inYear(year - 8, "06-01"));
    await run();
    const subs = await sql()<{ id: string }[]>`select id from organisation_subscriptions where customer_id = ${tag}`;
    expect(subs.map((r) => r.id)).toEqual([kept!.id]);
    expect(
      await sql()`select 1 from organisation_subscription_addons where subscription_id = ${gone!.id}`,
    ).toHaveLength(0);
    const orders = await sql()<
      { paidAt: Date }[]
    >`select paid_at from organisation_addon_orders where customer_id = ${tag}`;
    // fixed clock: dates the test set itself
    expect(orders.map((r) => r.paidAt.getUTCFullYear())).toEqual([year - 8]);
  });

  it("lets an organisation with marketplace records be erased, its records kept with its seller details", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const { course } = await draftCourse(ctx.app, owner.token);
    await sql()`insert into marketplace_sellers (tenant_id, legal_name, country, vat_number, registration_number) values (${tenantId}, 'Seller OÜ', 'EE', 'EE123456789', '16000000')`;
    const [order] = await sql()<
      { id: string }[]
    >`insert into orders (tenant_id, course_id, amount_cents, currency, status, paid_at, stripe_account)
      values (${tenantId}, ${course.id}, 4490, 'eur', 'paid', now(), 'platform') returning id`;
    const [invoice] = await sql()<
      { id: string }[]
    >`insert into marketplace_invoices (order_id, tenant_id, seller, number, buyer_name, gross_cents, tax_cents, rate_bps, currency)
      values (${order!.id}, ${tenantId}, 'organisation', ${`S-${randomBytes(3).toString("hex")}`}, 'Bob Buyer', 4490, 810, 2200, 'eur') returning id`;
    await sql()`insert into marketplace_entries (tenant_id, order_id, kind, source_id, gross_cents, share_cents, currency) values (${tenantId}, ${order!.id}, 'sale', ${order!.id}, 4490, 4000, 'eur')`;
    await sql()`insert into marketplace_commission_invoices (tenant_id, month, number, gross_cents, tax_cents, rate_bps, currency)
      -- fixed clock: any month will do: the row only has to exist
      values (${tenantId}, date_trunc('month', now())::date, ${`C-${randomBytes(3).toString("hex")}`}, 490, 88, 2200, 'eur')`;
    const [buyer] = await sql()<{ accountId: string }[]>`select account_id from users where id = ${owner.user.id}`;
    await sql()`insert into course_orders (account_id, tenant_id, user_id, size, pay, amount_cents, currency, status, paid_at)
      values (${buyer!.accountId}, ${tenantId}, ${owner.user.id}, 'short', 'money', 1690, 'eur', 'done', now())`;
    // Left and due, both notices sent (ADR 0315). The erasure 30 × 24 h after the export ends, as the schedule
    // writes it (organisation/erasure.ts): 30 calendar days in SQL differ by an hour over a change of daylight
    // saving time.
    await sql()`with departed as (
      insert into organisation_switch_requests (tenant_id, requested_at, switch_at, transition_until, retrieve_until)
      values (${tenantId}, now() - interval '101 days', now() - interval '100 days',
        now() - interval '100 days' + interval '30 days', now() - interval '100 days' + interval '30 days' + interval '30 days') returning id, retrieve_until
    )
    insert into organisation_erasures (tenant_id, basis, source_id, export_ends_at, erase_at, first_notice_at, last_notice_at)
    select ${tenantId}, 'switch', id, retrieve_until, retrieve_until + interval '720 hours', now() - interval '35 days', now() - interval '8 days' from departed`;
    // A plan and an add-on order with who asked and what they wrote.
    const [planRow] = await sql()<
      { id: string }[]
    >`insert into organisation_subscriptions (tenant_id, plan, interval, amount_cents, currency, status, checkout_request, checkout_url, created_by)
      values (${tenantId}, 'pro', 'month', 19900, 'eur', 'active', ${sql().json({ email: "anna@firma.test" })}, 'https://checkout.stripe.test/cs_1', ${buyer!.accountId}) returning id`;
    const [addonOrder] = await sql()<
      { id: string }[]
    >`insert into organisation_addon_orders (tenant_id, addon, quantity, status, message, created_by)
      values (${tenantId}, 'onboarding_team', 1, 'requested', 'Bitte Anna Muster anrufen', ${owner.user.id}) returning id`;
    const done = await runPlatformJob(ctx, platformJobRunner(ctx), "erase_organisation", { tenantId });
    expect(done.status, done.error ?? "").toBe("done");
    expect(done.result).toMatchObject({
      erased: true,
      accountingArchived: {
        marketplace_invoices: 1,
        marketplace_entries: 1,
        marketplace_commission_invoices: 1,
        orders: 1,
        course_orders: 1,
      },
    });
    expect(await sql()`select 1 from tenants where id = ${tenantId}`).toHaveLength(0);
    const [planLeft] = await sql()<
      { tenantId: string | null; checkoutRequest: object; checkoutUrl: string | null; createdBy: string | null }[]
    >`
      select tenant_id, checkout_request, checkout_url, created_by from organisation_subscriptions where id = ${planRow!.id}`;
    expect(planLeft).toEqual({ tenantId: null, checkoutRequest: {}, checkoutUrl: null, createdBy: null });
    const [orderLeft] = await sql()<
      { message: string; createdBy: string | null }[]
    >`select message, created_by from organisation_addon_orders where id = ${addonOrder!.id}`;
    expect(orderLeft).toEqual({ message: "", createdBy: null });
    const [kept] = await sql()<
      { tenantId: string; organisation: Record<string, string>; record: Record<string, unknown>; reason: string }[]
    >`
      select tenant_id, organisation, record, reason from accounting_archive where source = 'marketplace_invoices' and source_id = ${invoice!.id}`;
    expect(kept).toMatchObject({
      tenantId,
      reason: "organisation_erased",
      organisation: { name: "Seller OÜ", vatNumber: "EE123456789", registrationNumber: "16000000", country: "EE" },
    });
    expect(kept!.record).toMatchObject({ buyer_name: "Bob Buyer", gross_cents: 4490, item: "Kubernetes Networking" });
  }, 120_000);
});

describe("AI usage, tickets and declarations", () => {
  it("deletes the platform's AI records after 13 months, an organisation's own stay with it", async () => {
    const owner = await signup(ctx.app);
    const usage = (tenantId: string | null, at: Date, servedByPlatform: boolean | null) => sql()<{ id: string }[]>`
      insert into ai_usage (tenant_id, feature, provider, model, created_at, served_by_platform) values (${tenantId}, 'companion', 'mistral', 'small', ${at}, ${servedByPlatform}) returning id`;
    const [old] = await usage(null, months(14), true);
    const [young] = await usage(null, months(12), true);
    const [servedOld] = await usage(owner.user.tenantId, months(14), true);
    const [ownOld] = await usage(owner.user.tenantId, months(14), false);
    await run();
    const left = (
      await sql()<
        { id: string }[]
      >`select id::text from ai_usage where id in ${sql()([old!.id, young!.id, servedOld!.id, ownOld!.id])}`
    ).map((r) => r.id);
    expect(left.sort()).toEqual([String(young!.id), String(ownOld!.id)].sort());
  });

  it("deletes the platform queue's tickets three years after closing, with their attachments", async () => {
    const ticket = async (
      queue: "platform" | "organisation",
      status: string,
      closedMonthsAgo: number,
      tenantId: string | null = null,
    ) => {
      const at = months(closedMonthsAgo);
      const [t] = await sql()<{ id: string }[]>`
        insert into support_tickets (tenant_id, queue, subject, category, status, created_at, updated_at, resolved_at, reporter_account_id)
        values (${tenantId}, ${queue}, 'Old question', 'server', ${status}, ${at}, ${at}, ${status === "closed" || status === "resolved" ? at : null}, null) returning id`;
      return t!.id;
    };
    const owner = await signup(ctx.app);
    const gone = await ticket("platform", "closed", 37);
    const young = await ticket("platform", "closed", 35);
    const open = await ticket("platform", "open", 40);
    const org = await ticket("organisation", "closed", 40, owner.user.tenantId);
    const [message] = await sql()<
      { id: string }[]
    >`insert into support_ticket_messages (ticket_id, body, side) values (${gone}, 'see the file', 'reporter') returning id`;
    const key = `tickets/${gone}/${randomUUID()}`;
    await ctx.services.store.put(key, "log lines");
    await sql()`insert into support_ticket_files (ticket_id, message_id, filename, content_type, size_bytes, storage_key) values (${gone}, ${message!.id}, 'log.txt', 'text/plain', 9, ${key})`;
    await run();
    const left = (
      await sql()<{ id: string }[]>`select id from support_tickets where id in ${sql()([gone, young, open, org])}`
    ).map((r) => r.id);
    expect(left.sort()).toEqual([young, open, org].sort());
    expect(await ctx.services.store.size(key)).toBeNull();
    expect(await sql()`select 1 from erasure_file_cleanup where object_key = ${`tickets/${gone}`}`).toHaveLength(0);
  });

  it("deletes declarations three years after they came in", async () => {
    const declare = async (at: Date) =>
      (
        await sql()<{ id: string }[]>`
      insert into premium_terminations (kind, name, email, received_at, outcome) values ('cancel', 'Dee Clare', 'dee@example.test', ${at}, 'received') returning id`
      )[0]!.id;
    const gone = await declare(months(37));
    const kept = await declare(days(30));
    await run();
    const left = (
      await sql()<{ id: string }[]>`select id from premium_terminations where id in ${sql()([gone, kept])}`
    ).map((r) => r.id);
    expect(left).toEqual([kept]);
  });
});
