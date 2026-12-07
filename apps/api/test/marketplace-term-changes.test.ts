import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, setMarketplace, signup, type TestContext } from "./helpers.js";
import type { Mail, MemoryMailer } from "../src/mail/mailer.js";
import { sweepTermChanges, TERMS_NOTICE_DAYS } from "../src/payments/marketplace-term-changes.js";

/*
 * Changes of the marketplace's terms (ADR 0331, P2B Art. 3(2), Terms for Organisations Annex C): the
 * console writes them into marketplace_term_changes; the API mails the organisations they affect and
 * applies them 15 days after the mail, never before. A withdrawn change is mailed as withdrawn.
 */

let ctx: TestContext;
const sql = () => ctx.services.sql;
// Its own mailer that keeps every mail: in CI the database holds the organisations of every earlier
// test file, a change of the defaults mails all of them, and the shared memory mailer keeps only 200.
const sent: Mail[] = [];
const own = {
  send: async (m: Mail) => {
    sent.push(m);
  },
} as unknown as MemoryMailer;
const mailer = () => ({ sent }) as unknown as MemoryMailer;
const quiet = { warn: () => undefined, error: () => undefined };
const deps = () => ({ sql: sql(), mailer: own, config: ctx.config });
const DAY = 86_400_000;
let before: { commissionBps: number; saleModel: string | null };

beforeAll(async () => {
  ctx = await createTestApp();
  [before] = (await sql()<
    { commissionBps: number; saleModel: string | null }[]
  >`select commission_bps, sale_model from platform_marketplace`) as unknown as [typeof before];
  await sql()`delete from marketplace_term_changes`;
});
afterAll(async () => {
  await sql()`delete from marketplace_term_changes`;
  await sql()`update platform_marketplace set commission_bps = ${before.commissionBps}, sale_model = ${before.saleModel}`;
  await setMarketplace(ctx, { enabled: false });
  await ctx.close();
});

const propose = async (tenantId: string | null, terms: Record<string, unknown>, previous: Record<string, unknown>) =>
  (
    await sql()<{ id: string }[]>`
    insert into marketplace_term_changes (tenant_id, terms, previous, requested_by)
    values (${tenantId}, ${sql().json(terms as never)}, ${sql().json(previous as never)}, 'ops@platform.test') returning id`
  )[0]!.id;
const change = async (id: string) =>
  (
    await sql()<
      {
        notifiedAt: Date | null;
        effectiveAt: Date | null;
        appliedAt: Date | null;
        notified: number | null;
        withdrawalNotifiedAt: Date | null;
      }[]
    >`
  select notified_at, effective_at, applied_at, notified, withdrawal_notified_at from marketplace_term_changes where id = ${id}`
  )[0]!;
const commission = async () =>
  (await sql()<{ commissionBps: number }[]>`select commission_bps from platform_marketplace`)[0]!.commissionBps;
const mailsTo = (email: string) => mailer().sent.filter((m) => m.to === email);

describe("changes of the marketplace's terms (ADR 0331)", () => {
  it("mails the organisations they affect and applies a change of the defaults 15 days after the mail, not before", async () => {
    await setMarketplace(ctx, { enabled: true, allowOwn: true, allowMarketplace: true });
    await sql()`update platform_marketplace set commission_bps = 0`;
    const plain = await signup(ctx.app);
    const own = await signup(ctx.app);
    const outside = await signup(ctx.app);
    // Its own commission: a change of the default commission doesn't touch it.
    await sql()`insert into organisation_payments (tenant_id, commission_bps) values (${own.user.tenantId}, 500)`;
    // Not allowed to sell through the marketplace.
    await sql()`insert into organisation_payments (tenant_id, allow_marketplace) values (${outside.user.tenantId}, false)`;

    const id = await propose(null, { commissionBps: 1000 }, { commissionBps: 0 });
    const now = new Date();
    const first = await sweepTermChanges(deps(), quiet, now);
    expect(first.notified).toBe(1);
    const told = mailsTo(plain.user.email);
    expect(told).toHaveLength(1);
    expect(told[0]!.subject).toContain("the marketplace terms change on");
    expect(told[0]!.text).toContain("Commission (share of the net price): 0% → 10%");
    expect(mailsTo(own.user.email)).toHaveLength(0);
    expect(mailsTo(outside.user.email)).toHaveLength(0);
    const c = await change(id);
    expect(c.notifiedAt!.getTime()).toBe(now.getTime());
    expect(c.effectiveAt!.getTime() - c.notifiedAt!.getTime()).toBe(TERMS_NOTICE_DAYS * DAY);
    expect(await commission()).toBe(0);

    // Not mailed twice; not applied a day before.
    await sweepTermChanges(deps(), quiet, new Date(now.getTime() + 14 * DAY));
    expect(mailsTo(plain.user.email)).toHaveLength(1);
    expect(await commission()).toBe(0);
    expect((await change(id)).appliedAt).toBeNull();
    // The database refuses an earlier day too.
    await expect(
      sql()`update marketplace_term_changes set effective_at = notified_at + interval '14 days' where id = ${id}`,
    ).rejects.toMatchObject({ code: "23514" });

    const applied = await sweepTermChanges(deps(), quiet, new Date(now.getTime() + 15 * DAY + 60_000));
    expect(applied.applied).toBe(1);
    expect(await commission()).toBe(1000);
    expect((await change(id)).appliedAt).not.toBeNull();
    // An organisation's own commission stays.
    expect(
      (
        await sql()<
          { commissionBps: number }[]
        >`select commission_bps from organisation_payments where tenant_id = ${own.user.tenantId}`
      )[0]!.commissionBps,
    ).toBe(500);
  });

  it("an exception's change goes to its organisation only, in its administrators' language, and back to the default after 15 days", async () => {
    const org = await signup(ctx.app);
    await sql()`update users set locale = 'de' where id = ${org.user.id}`;
    await sql()`insert into organisation_payments (tenant_id, commission_bps) values (${org.user.tenantId}, 500)`;
    const id = await propose(org.user.tenantId, { commissionBps: null }, { commissionBps: 500 });
    const now = new Date();
    await sweepTermChanges(deps(), quiet, now);
    const told = mailsTo(org.user.email);
    expect(told).toHaveLength(1);
    expect(told[0]!.subject).toContain("Die Bedingungen des Marktplatzes ändern sich am");
    expect(told[0]!.text).toMatch(
      /Provision \(Anteil am Nettopreis\): 5\s?% → die Voreinstellung der Plattform \(10\s?%\)/,
    );
    expect((await change(id)).notified).toBe(1);
    await sweepTermChanges(deps(), quiet, new Date(now.getTime() + 15 * DAY + 1000));
    expect(
      (
        await sql()<
          { commissionBps: number | null }[]
        >`select commission_bps from organisation_payments where tenant_id = ${org.user.tenantId}`
      )[0]!.commissionBps,
    ).toBeNull();
  });

  it("one open change per scope; a withdrawn change is mailed as withdrawn and never applied", async () => {
    const org = await signup(ctx.app);
    const id = await propose(null, { saleModel: "agency" }, { saleModel: before.saleModel });
    await expect(propose(null, { holdDays: 30 }, { holdDays: 14 })).rejects.toMatchObject({
      constraint_name: "marketplace_term_changes_open",
    });
    const now = new Date();
    await sweepTermChanges(deps(), quiet, now);
    expect(mailsTo(org.user.email)).toHaveLength(1);
    await sql()`update marketplace_term_changes set cancelled_at = now(), cancelled_by = 'ops@platform.test' where id = ${id}`;
    const run = await sweepTermChanges(deps(), quiet, new Date(now.getTime() + 16 * DAY));
    expect(run).toMatchObject({ applied: 0, withdrawn: 1 });
    const mails = mailsTo(org.user.email);
    expect(mails).toHaveLength(2);
    expect(mails[1]!.subject).toContain("is withdrawn");
    expect((await change(id)).withdrawalNotifiedAt).not.toBeNull();
    expect(
      (await sql()<{ saleModel: string | null }[]>`select sale_model from platform_marketplace`)[0]!.saleModel,
    ).toBe(before.saleModel);
    // An exception may change only its own terms.
    await expect(propose(org.user.tenantId, { holdDays: 30 }, {})).rejects.toMatchObject({ code: "23514" });
  });
});
