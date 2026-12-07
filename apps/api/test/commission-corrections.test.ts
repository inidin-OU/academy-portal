import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSql, type Sql } from "../src/db/client.js";
import { CORRECTIONS_FROM_KEY, commissionMonths } from "../src/payments/commission-period.js";
import {
  commissionInvoicePdf,
  issueCommissionCorrection,
  issueCommissionCorrections,
  issueCommissionInvoice,
  issueFinishedMonths,
} from "../src/payments/commission-invoices.js";
import { recordSale } from "../src/payments/marketplace-balances.js";
import { bearer, createTestApp, signup, type TestContext, SESSION_ZONES } from "./helpers.js";
import { atInstant } from "./time.js";

// Late bookings (ADR 0552): a sale whose payment notice arrives after the commission invoice of its month was issued
// gets a corrective invoice for that month; nothing is invoiced twice, nothing left out. Instants in UTC: Helsinki is
// +02:00 in winter, so the company's December 2026 runs from 22:00Z on 30 November to 22:00Z on 31 December.

const sessions = new Map<string, Sql>();
const sqlIn = (zone: string) => sessions.get(zone)!;
const sql = () => sqlIn("Europe/Paris");
const tenants: string[] = [];
const silent = { error: () => undefined };
let ctx: TestContext;

beforeAll(async () => {
  for (const zone of SESSION_ZONES)
    sessions.set(zone, createSql(process.env.DATABASE_URL!, { max: 2, timeZone: zone }));
  ctx = await createTestApp();
});
afterAll(async () => {
  if (tenants.length) await sql()`delete from tenants where id = any(${tenants}::uuid[])`;
  for (const s of sessions.values()) await s.end();
  await ctx.close();
});

/** An organisation selling a course as agency; `order()` opens another paid order of it (10 % commission). */
async function agency(tenantId?: string) {
  const slug = `late-${randomUUID().slice(0, 8)}`;
  const id =
    tenantId ??
    (await sql()<{ id: string }[]>`insert into tenants (slug, name) values (${slug}, 'Late seller') returning id`)[0]!
      .id;
  if (!tenantId) tenants.push(id);
  const [u] = await sql()<{ id: string }[]>`
    insert into users (tenant_id, email, name, roles) values (${id}, ${`admin@${slug}.test`}, 'Ada', '{org_admin}') returning id`;
  const [c] = await sql()<{ id: string }[]>`
    insert into courses (tenant_id, slug, title, created_by) values (${id}, ${slug}, 'Late course', ${u!.id}) returning id`;
  const order = async (paidAt: string) =>
    (
      await sql()<{ id: string }[]>`
        insert into orders (tenant_id, course_id, amount_cents, tax_cents, currency, status, paid_at, stripe_account, sale_model, commission_bps, commission_fixed_cents)
        values (${id}, ${c!.id}, 10000, 0, 'eur', 'paid', ${new Date(paidAt)}, 'platform', 'agency', 1000, 0) returning id`
    )[0]!.id;
  return { tenantId: id, order };
}

/** A sale booked at `at` with its commission, the entry written at `created` (now by default). */
async function sale(
  s: { tenantId: string; order: (at: string) => Promise<string> },
  at: string,
  commission: number,
  created?: string,
) {
  const orderId = await s.order(at);
  const [e] = await sql()<{ id: string }[]>`
    insert into marketplace_entries (tenant_id, order_id, kind, source_id, gross_cents, commission_cents, share_cents, currency, occurred_at, available_at, created_at)
    values (${s.tenantId}, ${orderId}, 'sale', ${`late:${randomUUID()}`}, ${commission * 10}, ${commission}, ${commission * 9}, 'eur', ${new Date(at)}, ${new Date(at)}, ${created ? new Date(created) : new Date()})
    returning id`;
  return e!.id;
}

const invoices = (tenantId: string) =>
  sql()<
    { id: string; month: string; number: string; grossCents: number; rateBps: number; correctsId: string | null }[]
  >`
    select id, to_char(month, 'YYYY-MM') as month, number, gross_cents, rate_bps, corrects_id
    from marketplace_commission_invoices where tenant_id = ${tenantId}
    order by month, corrects_id is not null, issued_at, number`;

/** Every entry with a commission of the organisation is on exactly one invoice, and the invoices sum them. */
async function eachOnOne(tenantId: string) {
  const [r] = await sql()<{ entries: number; off: number; invoiced: number; booked: number }[]>`
    select count(*)::int as entries, count(*) filter (where commission_invoice_id is null)::int as off,
      (select coalesce(sum(gross_cents), 0)::int from marketplace_commission_invoices where tenant_id = ${tenantId}) as invoiced,
      coalesce(sum(commission_cents), 0)::int as booked
    from marketplace_entries where tenant_id = ${tenantId} and commission_cents <> 0`;
  return r!;
}

describe("the end of a month (F2, decided 03.12.)", () => {
  it("invoices a month from its end in Helsinki, no day of grace", async () => {
    const s = await agency();
    await sale(s, "2026-11-10T10:00:00Z", 100);
    expect(await atInstant("2026-11-30T21:59:59Z", () => issueCommissionInvoice(sql(), s.tenantId, "2026-11"))).toBe(
      null,
    );
    expect(
      await atInstant("2026-11-30T22:00:00Z", () => issueCommissionInvoice(sql(), s.tenantId, "2026-11")),
    ).not.toBe(null);
  });
});

describe("a sale reported after its month's invoice", () => {
  it("gets a corrective invoice for that month from the next run, with its own number and the month's rate", async () => {
    const s = await agency();
    await sale(s, "2026-11-10T10:00:00Z", 100);
    await atInstant("2026-12-01T08:00:00Z", () => issueCommissionInvoice(sql(), s.tenantId, "2026-11"));
    await sql()`update marketplace_commission_invoices set rate_bps = 2200, note = 'Rate of November' where tenant_id = ${s.tenantId}`;
    // The payment notice of a sale at 23:30 in Helsinki on 30 November arrives on 3 December (the provider's time).
    const late = await s.order("2026-11-30T21:30:00Z");
    await recordSale(sql(), late);
    // It is on no invoice and shows as a correction waiting for the run; December does not take it.
    const before = await atInstant("2026-12-03T08:00:00Z", () => commissionMonths(sql(), s.tenantId));
    expect(before.map((m) => [m.month, m.number === null, m.corrects !== null, m.grossCents])).toEqual([
      ["2026-11", false, false, 100],
      ["2026-11", true, true, 1000],
    ]);
    const issued = await atInstant("2026-12-03T08:00:00Z", () => issueCommissionCorrections(sql(), silent));
    const [november, correction, ...more] = await invoices(s.tenantId);
    expect(more).toEqual([]);
    expect(issued).toContain(correction!.id);
    expect(correction).toMatchObject({ month: "2026-11", grossCents: 1000, rateBps: 2200, correctsId: november!.id });
    expect(correction!.number).toMatch(/^COM-2026-\d{5}$/);
    expect(correction!.number).not.toBe(november!.number);
    const [c] = await sql()<{ taxCents: number; note: string; periodStart: Date; periodEnd: Date }[]>`
      select tax_cents, note, period_start, period_end from marketplace_commission_invoices where id = ${correction!.id}`;
    expect(c!.taxCents).toBe(Math.round((1000 * 2200) / 12200));
    expect(c!.note).toBe("Rate of November");
    expect([c!.periodStart.toISOString(), c!.periodEnd.toISOString()]).toEqual([
      "2026-10-31T22:00:00.000Z",
      "2026-11-30T22:00:00.000Z",
    ]);
    // The list names it beside its month's invoice; the next run finds nothing more.
    const after = await atInstant("2026-12-03T09:00:00Z", () => commissionMonths(sql(), s.tenantId));
    expect(after.map((m) => [m.month, m.number, m.corrects])).toEqual([
      ["2026-11", november!.number, null],
      ["2026-11", correction!.number, november!.number],
    ]);
    await atInstant("2026-12-03T14:00:00Z", () => issueCommissionCorrections(sql(), silent));
    expect(await invoices(s.tenantId)).toHaveLength(2);
    expect(await eachOnOne(s.tenantId)).toEqual({ entries: 2, off: 0, invoiced: 1100, booked: 1100 });
  });

  it("leaves a sale of the next month in Helsinki (still the month before in Paris) to the next month's invoice", async () => {
    const s = await agency();
    await sale(s, "2026-11-10T10:00:00Z", 100);
    await atInstant("2026-12-01T08:00:00Z", () => issueCommissionInvoice(sql(), s.tenantId, "2026-11"));
    await sale(s, "2026-11-30T22:30:00Z", 7); // 23:30 in Paris, 00:30 on 1 December in Helsinki
    expect(await atInstant("2026-12-03T08:00:00Z", () => issueCommissionCorrection(sql(), s.tenantId, "2026-11"))).toBe(
      null,
    );
    await atInstant("2027-01-02T08:00:00Z", () => issueCommissionInvoice(sql(), s.tenantId, "2026-12"));
    expect((await invoices(s.tenantId)).map((i) => [i.month, i.grossCents, i.correctsId === null])).toEqual([
      ["2026-11", 100, true],
      ["2026-12", 7, true],
    ]);
  });

  it("corrects an invoice from before the move to Helsinki over its own period, the Paris month", async () => {
    const s = await agency();
    await sale(s, "2026-10-15T10:00:00Z", 5);
    // November as the code before Z5 issued it, in a Paris session: its period ends at 23:00Z on 30 November. Its date
    // is the test's, not the database's clock (issued_at would be now(): later than the correction's at 08:00Z).
    await sql()`insert into marketplace_commission_invoices (tenant_id, month, number, gross_cents, tax_cents, rate_bps, currency, issued_at)
      values (${s.tenantId}, '2026-11-01', ${`COM-OLD-${randomUUID().slice(0, 8)}`}, 0, 0, 0, 'eur', '2026-12-01T08:00:00Z')`;
    await sale(s, "2026-11-30T22:30:00Z", 9); // reported late: Paris November, Helsinki December
    await atInstant("2026-12-03T08:00:00Z", () => issueCommissionCorrections(sql(), silent));
    const all = await invoices(s.tenantId);
    expect(all.map((i) => [i.month, i.grossCents, i.correctsId === null])).toEqual([
      ["2026-11", 0, true],
      ["2026-11", 9, false],
    ]);
    // December starts where Paris's November ended: the sale is not invoiced again.
    await atInstant("2027-01-02T08:00:00Z", () => issueCommissionInvoice(sql(), s.tenantId, "2026-12"));
    expect((await invoices(s.tenantId)).filter((i) => i.month === "2026-12")).toEqual([]);
  });

  it("numbers a correction in the year of its own date in Helsinki", async () => {
    const s = await agency();
    await sale(s, "2026-12-10T10:00:00Z", 100);
    await atInstant("2026-12-31T22:10:00Z", () => issueCommissionInvoice(sql(), s.tenantId, "2026-12"));
    await sale(s, "2026-12-31T21:00:00Z", 30); // 23:00 on New Year's Eve in Helsinki, reported at 00:30
    const at = "2026-12-31T22:30:00Z"; // 23:30 in Paris, 00:30 on 1 January in Helsinki
    const row = await atInstant(at, () => issueCommissionCorrection(sql(), s.tenantId, "2026-12"));
    const [c] = await sql()<{ number: string; issuedAt: Date; timeZone: string }[]>`
      select number, issued_at, time_zone from marketplace_commission_invoices where id = ${row!.id}`;
    expect(c!.number).toMatch(/^COM-2027-\d{5}$/);
    expect([c!.issuedAt.toISOString(), c!.timeZone]).toEqual(["2026-12-31T22:30:00.000Z", "Europe/Helsinki"]);
  });
});

describe("nothing twice", () => {
  it("issues one correction when several runs and sessions ask at once", async () => {
    const s = await agency();
    await sale(s, "2026-11-10T10:00:00Z", 100);
    await atInstant("2026-12-01T08:00:00Z", () => issueCommissionInvoice(sql(), s.tenantId, "2026-11"));
    await sale(s, "2026-11-20T10:00:00Z", 11);
    await sale(s, "2026-11-21T10:00:00Z", 13);
    await atInstant("2026-12-03T08:00:00Z", () =>
      Promise.all([
        ...SESSION_ZONES.map((z) => issueCommissionCorrection(sqlIn(z), s.tenantId, "2026-11")),
        issueCommissionCorrections(sql(), silent),
      ]),
    );
    const all = await invoices(s.tenantId);
    expect(all.map((i) => [i.grossCents, i.correctsId !== null])).toEqual([
      [100, false],
      [24, true],
    ]);
    expect(await eachOnOne(s.tenantId)).toEqual({ entries: 3, off: 0, invoiced: 124, booked: 124 });
  });

  it("keeps a month's invoice and a correction of the month before apart when written at once", async () => {
    const s = await agency();
    await sale(s, "2026-11-10T10:00:00Z", 100);
    await atInstant("2026-12-01T08:00:00Z", () => issueCommissionInvoice(sql(), s.tenantId, "2026-11"));
    await sale(s, "2026-12-10T10:00:00Z", 200);
    await sale(s, "2026-11-25T10:00:00Z", 40); // November, reported in January
    await atInstant("2027-01-02T08:00:00Z", () =>
      Promise.all([
        issueCommissionInvoice(sqlIn("UTC"), s.tenantId, "2026-12"),
        issueCommissionCorrection(sqlIn("Pacific/Auckland"), s.tenantId, "2026-11"),
      ]),
    );
    expect((await invoices(s.tenantId)).map((i) => [i.month, i.grossCents, i.correctsId !== null]).sort()).toEqual([
      ["2026-11", 100, false],
      ["2026-11", 40, true],
      ["2026-12", 200, false],
    ]);
    expect(await eachOnOne(s.tenantId)).toEqual({ entries: 3, off: 0, invoiced: 340, booked: 340 });
  });

  it("finds an old open month behind more than 36 newer months that are never invoiced", async () => {
    // A month with only refunds holds commission below zero: it is never issued and stays among the months with
    // entries on no invoice. Thirty-seven of them used to fill the 36 months looked at, so an older month with a real
    // sale was never found.
    const s = await agency();
    const orderId = await s.order("2023-01-10T10:00:00Z");
    const entry = (at: string, kind: "sale" | "refund", commission: number) =>
      sql()`insert into marketplace_entries (tenant_id, order_id, kind, source_id, gross_cents, commission_cents, share_cents, currency, occurred_at, available_at)
        values (${s.tenantId}, ${orderId}, ${kind}, ${`old:${randomUUID()}`}, ${commission * 10}, ${commission}, ${commission * 9}, 'eur', ${new Date(at)}, ${new Date(at)})`;
    await entry("2023-01-10T10:00:00Z", "sale", 100);
    for (let i = 0; i < 37; i++) {
      const month = new Date(Date.UTC(2023, 1 + i, 15, 10));
      await entry(month.toISOString(), "refund", -10);
    }
    const months = await atInstant("2026-12-05T12:00:00Z", () => commissionMonths(sql(), s.tenantId));
    expect(months.find((m) => m.month === "2023-01")).toMatchObject({ grossCents: 100, number: null });
  });

  it("puts the entries on an invoice the code before this wrote (an admin console not yet updated)", async () => {
    const s = await agency();
    await sale(s, "2026-11-10T10:00:00Z", 100);
    await sql()`insert into marketplace_commission_invoices (tenant_id, month, number, gross_cents, tax_cents, rate_bps, currency, issued_at, period_start, period_end)
      values (${s.tenantId}, '2026-11-01', ${`COM-OLD-${randomUUID().slice(0, 8)}`}, 100, 0, 0, 'eur', '2026-12-01T08:00:00Z', '2026-10-31T22:00:00Z', '2026-11-30T22:00:00Z')`;
    expect(await eachOnOne(s.tenantId)).toEqual({ entries: 1, off: 0, invoiced: 100, booked: 100 });
    expect(await atInstant("2026-12-03T08:00:00Z", () => issueCommissionCorrection(sql(), s.tenantId, "2026-11"))).toBe(
      null,
    );
  });
});

describe("late bookings from before the rollout (F3, decided: none get a correction)", () => {
  it("corrects only bookings since the setting's moment; without one, every one", async () => {
    const s = await agency();
    await sale(s, "2026-11-10T10:00:00Z", 100);
    await atInstant("2026-12-01T08:00:00Z", () => issueCommissionInvoice(sql(), s.tenantId, "2026-11"));
    const [setting] = await sql()<
      { value: unknown }[]
    >`select value from platform_settings where key = ${CORRECTIONS_FROM_KEY}`;
    try {
      await sql()`update platform_settings set value = ${sql().json("2026-12-02T00:00:00Z")} where key = ${CORRECTIONS_FROM_KEY}`;
      await sale(s, "2026-11-20T10:00:00Z", 3, "2026-12-01T12:00:00Z"); // booked before the moment: stays as it was
      expect(
        await atInstant("2026-12-03T08:00:00Z", () => issueCommissionCorrection(sql(), s.tenantId, "2026-11")),
      ).toBe(null);
      expect(await commissionMonths(sql(), s.tenantId)).toHaveLength(1);
      await sql()`update platform_settings set value = 'null'::jsonb where key = ${CORRECTIONS_FROM_KEY}`;
      await atInstant("2026-12-03T08:00:00Z", () => issueCommissionCorrection(sql(), s.tenantId, "2026-11"));
      expect((await invoices(s.tenantId)).map((i) => i.grossCents)).toEqual([100, 3]);
    } finally {
      await sql()`update platform_settings set value = ${sql().json(setting!.value as string)} where key = ${CORRECTIONS_FROM_KEY}`;
    }
  });
});

describe("the invoices issued before the migration", () => {
  // The migration's step that gives the invoices issued so far their entries, run again (it changes nothing twice).
  const migration = readFileSync(
    new URL("../migrations/0546_commission_corrections_for_late_bookings.sql", import.meta.url),
    "utf8",
  );
  const backfill = migration.slice(
    migration.indexOf("with entries as"),
    migration.indexOf(";", migration.indexOf("with entries as")) + 1,
  );

  it("puts the entries booked by then on them; a later one stays open for its correction; a mismatch takes all", async () => {
    const fits = await agency();
    const onTime = await sale(fits, "2026-11-10T10:00:00Z", 100, "2026-11-10T10:00:01Z");
    const lateOne = await sale(fits, "2026-11-20T10:00:00Z", 50, "2026-12-05T10:00:00Z");
    const off = await agency();
    const a = await sale(off, "2026-11-10T10:00:00Z", 100, "2026-11-10T10:00:01Z");
    const b = await sale(off, "2026-11-20T10:00:00Z", 50, "2026-12-05T10:00:00Z");
    for (const [s, gross] of [
      [fits, 100],
      [off, 120],
    ] as const)
      await sql()`insert into marketplace_commission_invoices (tenant_id, month, number, gross_cents, tax_cents, rate_bps, currency, issued_at, period_start, period_end)
        values (${s.tenantId}, '2026-11-01', ${`COM-OLD-${randomUUID().slice(0, 8)}`}, ${gross}, 0, 0, 'eur', '2026-12-01T08:00:00Z', '2026-10-31T22:00:00Z', '2026-11-30T22:00:00Z')`;
    // As before the migration: on no invoice.
    await sql()`update marketplace_entries set commission_invoice_id = null where tenant_id in (${fits.tenantId}, ${off.tenantId})`;
    await sql().unsafe(backfill);
    await sql().unsafe(backfill);
    const on = async (id: string) =>
      (
        await sql()<
          { on: boolean }[]
        >`select commission_invoice_id is not null as on from marketplace_entries where id = ${id}`
      )[0]!.on;
    expect([await on(onTime), await on(lateOne), await on(a), await on(b)]).toEqual([true, false, true, true]);
  });
});

describe("the organisation's copies", () => {
  it("opens an issued invoice by its number, never issuing one", async () => {
    const owner = await signup(ctx.app);
    const s = await agency(owner.user.tenantId);
    await sale(s, "2026-11-10T10:00:00Z", 100);
    await atInstant("2026-12-01T08:00:00Z", () => issueCommissionInvoice(sql(), s.tenantId, "2026-11"));
    await sale(s, "2026-11-20T10:00:00Z", 20);
    const row = await atInstant("2026-12-03T08:00:00Z", () => issueCommissionCorrection(sql(), s.tenantId, "2026-11"));
    const [issued] = await sql()<
      { number: string }[]
    >`select number from marketplace_commission_invoices where id = ${row!.id}`;
    const number = issued!.number;
    const pdf = await ctx.app.inject({
      method: "GET",
      url: `/v1/admin/marketplace/commission-invoices/2026-11/${number}`,
      headers: bearer(owner.token),
    });
    expect([pdf.statusCode, pdf.headers["content-type"]]).toEqual([200, "application/pdf"]);
    const missing = await ctx.app.inject({
      method: "GET",
      url: "/v1/admin/marketplace/commission-invoices/2026-10/COM-2026-99999",
      headers: bearer(owner.token),
    });
    expect(missing.statusCode).toBe(404);
    // In German, the corrective invoice as a PDF of its own.
    const de = await commissionInvoicePdf({ sql: sql(), config: ctx.config }, s.tenantId, "2026-11", "de", number);
    expect(de?.number).toBe(number);
    expect(de!.bytes.length).toBeGreaterThan(1000);
  });
});

describe("the run issues the finished months' own invoices (F5)", () => {
  it("from 00:00 on the 1st in Helsinki, oldest first, each once; the running month not", async () => {
    const s = await agency();
    await sale(s, "2026-11-10T10:00:00Z", 100);
    await sale(s, "2026-12-10T10:00:00Z", 200);
    await sale(s, "2026-12-31T22:30:00Z", 7); // 00:30 on 1 January in Helsinki: January, still running
    await atInstant("2026-12-31T21:59:59Z", () => issueFinishedMonths(sql(), silent));
    expect((await invoices(s.tenantId)).map((i) => [i.month, i.grossCents])).toEqual([["2026-11", 100]]);
    await atInstant("2026-12-31T22:00:00Z", () =>
      Promise.all([issueFinishedMonths(sql(), silent), issueFinishedMonths(sqlIn("UTC"), silent)]),
    );
    expect((await invoices(s.tenantId)).map((i) => [i.month, i.grossCents])).toEqual([
      ["2026-11", 100],
      ["2026-12", 200],
    ]);
  });
});

/** A sale of a new order of the organisation as agency, booked at `at`; its order's id. */
async function sold(s: Awaited<ReturnType<typeof agency>>, at: string, commission: number) {
  const orderId = await s.order(at);
  await sql()`insert into marketplace_entries (tenant_id, order_id, kind, source_id, gross_cents, commission_cents, share_cents, currency, occurred_at, available_at)
    values (${s.tenantId}, ${orderId}, 'sale', ${`sale:${orderId}`}, ${commission * 10}, ${commission}, ${commission * 9}, 'eur', ${new Date(at)}, ${new Date(at)})`;
  return orderId;
}

/** The refund of an order's sale, booked at `at` (its commission comes back). */
const refunded = (s: { tenantId: string }, orderId: string, at: string, commission: number) =>
  sql()`insert into marketplace_entries (tenant_id, order_id, kind, source_id, gross_cents, commission_cents, share_cents, currency, occurred_at, available_at)
    values (${s.tenantId}, ${orderId}, 'refund', ${`refund:${orderId}:${randomUUID()}`}, ${-commission * 10}, ${-commission}, ${-commission * 9}, 'eur', ${new Date(at)}, ${new Date(at)})`;

/** The invoices a credit note names. */
const creditRefs = (creditId: string) =>
  sql()<{ number: string }[]>`select i.number from marketplace_commission_credit_refs r
    join marketplace_commission_invoices i on i.id = r.invoice_id where r.credit_id = ${creditId} order by i.number`;

describe("a month below nothing gets a credit note, one of exactly nothing none (decided 03.12.)", () => {
  // The test database has the rollout's moment of migration 0546 (its run): these months end before it, and credit
  // notes come only for months after it (QF3). Here no moment, as an installation without it; the last test sets one.
  let setting: unknown;
  beforeAll(async () => {
    [{ value: setting }] =
      (await sql()`select value from platform_settings where key = ${CORRECTIONS_FROM_KEY}`) as unknown as [
        { value: unknown },
      ];
    await sql()`update platform_settings set value = 'null'::jsonb where key = ${CORRECTIONS_FROM_KEY}`;
  });
  afterAll(async () => {
    await sql()`update platform_settings set value = ${sql().json(setting as string)} where key = ${CORRECTIONS_FROM_KEY}`;
  });
  it("names the invoice of the refunded sale, at its rate; a month of exactly nothing is done without a document", async () => {
    const s = await agency();
    const october = await sold(s, "2026-10-10T10:00:00Z", 100);
    await atInstant("2026-11-02T08:00:00Z", () => issueCommissionInvoice(sql(), s.tenantId, "2026-10"));
    await sql()`update marketplace_commission_invoices set rate_bps = 2200, note = 'Rate of October' where tenant_id = ${s.tenantId}`;
    // November: only the refund of October's sale. December: a sale refunded in the same month.
    await refunded(s, october, "2026-11-12T10:00:00Z", 100);
    const december = await sold(s, "2026-12-05T10:00:00Z", 50);
    await refunded(s, december, "2026-12-20T10:00:00Z", 50);
    const open = await atInstant("2027-01-05T08:00:00Z", () => commissionMonths(sql(), s.tenantId));
    expect(open.filter((m) => m.number === null).map((m) => [m.month, m.grossCents, m.issuable])).toEqual([
      ["2026-11", -100, true],
    ]);
    await atInstant("2027-01-05T08:00:00Z", () => issueFinishedMonths(sql(), silent));
    const [oct, nov, ...more] = await invoices(s.tenantId);
    expect(more).toEqual([]);
    expect(nov).toMatchObject({ month: "2026-11", grossCents: -100, rateBps: 2200, correctsId: null });
    expect(nov!.number).toMatch(/^COM-2027-\d{5}$/);
    expect((await creditRefs(nov!.id)).map((r) => r.number)).toEqual([oct!.number]);
    const [c] = await sql()<{ taxCents: number; note: string }[]>`
      select tax_cents, note from marketplace_commission_invoices where id = ${nov!.id}`;
    expect(c).toEqual({ taxCents: Math.round((-100 * 2200) / 12200), note: "Rate of October" });
    // Nothing open any more: December came to nothing.
    const after = await atInstant("2027-01-05T09:00:00Z", () => commissionMonths(sql(), s.tenantId));
    expect(after.filter((m) => m.number === null)).toEqual([]);
    // Its PDF, a credit note naming the invoice.
    const de = await commissionInvoicePdf({ sql: sql(), config: ctx.config }, s.tenantId, "2026-11", "de", nov!.number);
    expect(de!.bytes.length).toBeGreaterThan(1000);
    // A sale of November reported later goes on a correction of the credit note, at its rate.
    const extra = await s.order("2026-11-25T10:00:00Z");
    await sql()`insert into marketplace_entries (tenant_id, order_id, kind, source_id, gross_cents, commission_cents, share_cents, currency, occurred_at, available_at)
      values (${s.tenantId}, ${extra}, 'sale', ${`sale:${extra}`}, 70, 7, 63, 'eur', '2026-11-25T10:00:00Z', '2026-11-25T10:00:00Z')`;
    await atInstant("2027-01-06T08:00:00Z", () => issueCommissionCorrections(sql(), silent));
    const correction = (await invoices(s.tenantId)).find((i) => i.correctsId === nov!.id);
    expect(correction).toMatchObject({ month: "2026-11", rateBps: 2200 });
  });

  it("one credit note per rate where the refunded sales were invoiced at different rates", async () => {
    const s = await agency();
    const september = await sold(s, "2026-09-10T10:00:00Z", 100);
    await atInstant("2026-10-02T08:00:00Z", () => issueCommissionInvoice(sql(), s.tenantId, "2026-09"));
    await sql()`update marketplace_commission_invoices set rate_bps = 2000 where tenant_id = ${s.tenantId} and month = '2026-09-01'`;
    const october = await sold(s, "2026-10-10T10:00:00Z", 60);
    await atInstant("2026-11-02T08:00:00Z", () => issueCommissionInvoice(sql(), s.tenantId, "2026-10"));
    await sql()`update marketplace_commission_invoices set rate_bps = 2400 where tenant_id = ${s.tenantId} and month = '2026-10-01'`;
    await refunded(s, september, "2026-11-05T10:00:00Z", 100);
    await refunded(s, october, "2026-11-06T10:00:00Z", 60);
    await atInstant("2026-12-03T08:00:00Z", () => issueCommissionInvoice(sql(), s.tenantId, "2026-11"));
    const credits = (await invoices(s.tenantId)).filter((i) => i.month === "2026-11");
    expect(credits.map((c) => [c.rateBps, c.grossCents, c.correctsId]).sort()).toEqual([
      [2000, -100, null],
      [2400, -60, null],
    ]);
    const [sep, oct] = (await invoices(s.tenantId)).filter((i) => i.month !== "2026-11");
    const byRate = new Map(credits.map((c) => [c.rateBps, c.id]));
    expect((await creditRefs(byRate.get(2000)!)).map((r) => r.number)).toEqual([sep!.number]);
    expect((await creditRefs(byRate.get(2400)!)).map((r) => r.number)).toEqual([oct!.number]);
    expect(await eachOnOne(s.tenantId)).toEqual({ entries: 4, off: 0, invoiced: 0, booked: 0 });
  });

  it("numbers a credit note in the year of its own date and names December's invoice from January", async () => {
    const s = await agency();
    const december = await sold(s, "2026-12-10T10:00:00Z", 80);
    await atInstant("2027-01-02T08:00:00Z", () => issueCommissionInvoice(sql(), s.tenantId, "2026-12"));
    await refunded(s, december, "2027-01-15T10:00:00Z", 80);
    await atInstant("2027-02-01T08:00:00Z", () => issueCommissionInvoice(sql(), s.tenantId, "2027-01"));
    const [dec, jan] = await invoices(s.tenantId);
    expect(jan).toMatchObject({ month: "2027-01", grossCents: -80 });
    expect(jan!.number).toMatch(/^COM-2027-\d{5}$/);
    expect((await creditRefs(jan!.id)).map((r) => r.number)).toEqual([dec!.number]);
  });

  it("from the rollout only: an older month below nothing is not open and gets none (QF3)", async () => {
    const s = await agency();
    const october = await sold(s, "2026-10-10T10:00:00Z", 100);
    await atInstant("2026-11-02T08:00:00Z", () => issueCommissionInvoice(sql(), s.tenantId, "2026-10"));
    await refunded(s, october, "2026-11-12T10:00:00Z", 100);
    await sql()`update platform_settings set value = ${sql().json("2026-12-02T00:00:00Z")} where key = ${CORRECTIONS_FROM_KEY}`;
    const open = await atInstant("2026-12-03T08:00:00Z", () => commissionMonths(sql(), s.tenantId));
    expect(open.filter((m) => m.number === null)).toEqual([]);
    expect(await atInstant("2026-12-03T08:00:00Z", () => issueCommissionInvoice(sql(), s.tenantId, "2026-11"))).toBe(
      null,
    );
    // afterAll puts the moment back.
  });
});
