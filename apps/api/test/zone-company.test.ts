import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSql, type Sql } from "../src/db/client.js";
import {
  commissionIssuable,
  commissionIssuableDay,
  commissionIssuableFrom,
  commissionMonths,
  openPeriod,
} from "../src/payments/commission-period.js";
import { nextNumber } from "../src/payments/invoice-numbers.js";
import { periodDaySql } from "../src/payments/marketplace-invoices.js";
import { issueCommissionInvoice } from "../src/payments/commission-invoices.js";
import { defaultReportYear, sellerReport } from "../src/payments/seller-report.js";
import { localDay } from "../src/time/calendar.js";
import {
  companyDateTime,
  companyDay,
  companyMonth,
  companyPeriod,
  companyYear,
  documentDay,
  issueStamp,
} from "../src/time/company.js";
import { SESSION_ZONES } from "./helpers.js";
import { atInstant } from "./time.js";

// Stage 3 of ADR 0535 (bundle Z5): what the company behind the platform issues counts in its zone, Europe/Helsinki,
// whatever the platform zone (Paris here) and the database session say. Every instant is written out in UTC. Helsinki
// is +02:00 in winter and +03:00 in summer, one hour ahead of Paris all year: both change their clocks at 01:00Z on
// 28 March and 31 October 2027. So the company's year begins at 22:00Z on 31 December, its third quarter of 2027 at
// 21:00Z on 30 June, and its November 2027 at 22:00Z on 31 October (after the change), Paris's an hour later.

const iso = (d: Date) => d.toISOString();
const sessions = new Map<string, Sql>();
const sqlIn = (zone: string) => sessions.get(zone)!;
const sql = () => sqlIn("Europe/Paris");
const tenants: string[] = [];

beforeAll(() => {
  for (const zone of SESSION_ZONES)
    sessions.set(zone, createSql(process.env.DATABASE_URL!, { max: 2, timeZone: zone }));
});
afterAll(async () => {
  if (tenants.length) await sql()`delete from tenants where id = any(${tenants}::uuid[])`;
  for (const s of sessions.values()) await s.end();
});

/** An organisation selling a course as agency, with one paid order its entries belong to. */
async function agency(): Promise<{ tenantId: string; orderId: string }> {
  const slug = `z5-${randomUUID().slice(0, 8)}`;
  const [t] = await sql()<
    { id: string }[]
  >`insert into tenants (slug, name) values (${slug}, 'Z5 seller') returning id`;
  tenants.push(t!.id);
  const [u] = await sql()<{ id: string }[]>`
    insert into users (tenant_id, email, name, roles) values (${t!.id}, ${`admin@${slug}.test`}, 'Ada', '{org_admin}') returning id`;
  const [c] = await sql()<{ id: string }[]>`
    insert into courses (tenant_id, slug, title, created_by) values (${t!.id}, 'z5', 'Z5 course', ${u!.id}) returning id`;
  const [o] = await sql()<{ id: string }[]>`
    insert into orders (tenant_id, course_id, amount_cents, tax_cents, currency, status, paid_at, stripe_account, sale_model, commission_bps, commission_fixed_cents)
    values (${t!.id}, ${c!.id}, 10000, 0, 'eur', 'paid', now(), 'platform', 'agency', 1000, 0) returning id`;
  return { tenantId: t!.id, orderId: o!.id };
}

/** A sale booked at `at` with its commission. */
const sale = (s: { tenantId: string; orderId: string }, at: string, commission: number) =>
  sql()`insert into marketplace_entries (tenant_id, order_id, kind, source_id, gross_cents, commission_cents, share_cents, currency, occurred_at, available_at)
    values (${s.tenantId}, ${s.orderId}, 'sale', ${`z5:${randomUUID()}`}, ${commission * 10}, ${commission}, ${commission * 9}, 'eur', ${new Date(at)}, ${new Date(at)})`;

/**
 * A commission invoice as the code before Z5 wrote it: no zone, no period, in a Paris session (the trigger fills it).
 * Issued at 08:00 Paris on the first of the next month, not at the real clock's now() (portal #123).
 */
const issuedInParis = (tenantId: string, month: string, gross: number) =>
  sql()`insert into marketplace_commission_invoices (tenant_id, month, number, gross_cents, tax_cents, rate_bps, currency, issued_at)
    values (${tenantId}, ${`${month}-01`}::date, ${`COM-Z5-${randomUUID().slice(0, 8)}`}, ${gross}, 0, 0, 'eur',
      ((${`${month}-01`}::date + interval '1 month' + interval '8 hours')::timestamp at time zone 'Europe/Paris'))`;

const periodOf = async (tenantId: string, month: string) =>
  (
    await sql()<{ periodStart: Date; periodEnd: Date; grossCents: number; number: string; timeZone: string }[]>`
      select period_start, period_end, gross_cents, number, time_zone from marketplace_commission_invoices
      where tenant_id = ${tenantId} and month = ${`${month}-01`}::date`
  )[0];

describe("the company's calendar (pure)", () => {
  it.each([
    ["2026-12-31T21:59:59Z", "2026-12-31", 2026],
    ["2026-12-31T22:00:00Z", "2027-01-01", 2027],
    ["2027-03-28T00:59:59Z", "2027-03-28", 2027], // 02:59 Helsinki, before the change
    ["2027-06-30T20:59:59Z", "2027-06-30", 2027],
    ["2027-06-30T21:00:00Z", "2027-07-01", 2027],
    ["2027-10-31T21:59:59Z", "2027-10-31", 2027],
    ["2027-10-31T22:00:00Z", "2027-11-01", 2027],
  ])("the company's day of %s is %s", (at, day, year) => {
    expect(companyDay(new Date(at))).toBe(day);
    expect(companyYear(new Date(at))).toBe(year);
  });

  it("cuts months and quarters at midnight in Helsinki, an hour before Paris, over both changes of time", () => {
    const march = companyMonth("2027-03");
    expect([iso(march.start), iso(march.next)]).toEqual(["2027-02-28T22:00:00.000Z", "2027-03-31T21:00:00.000Z"]);
    const november = companyMonth("2027-11");
    expect([iso(november.start), iso(november.next)]).toEqual(["2027-10-31T22:00:00.000Z", "2027-11-30T22:00:00.000Z"]);
    // 22:30Z on 31 October: November in Helsinki, still October in Paris.
    expect(companyPeriod("month", new Date("2027-10-31T22:30:00Z")).key).toBe("2027-11-01");
    expect(localDay("Europe/Paris", new Date("2027-10-31T22:30:00Z"))).toBe("2027-10-31");
    // 21:30Z on 30 June: the third quarter in Helsinki (00:30), the second in Paris (23:30).
    expect(companyPeriod("quarter", new Date("2027-06-30T21:30:00Z")).key).toBe("2027-07-01");
    expect(localDay("Europe/Paris", new Date("2027-06-30T21:30:00Z"))).toBe("2027-06-30");
  });

  it("takes the instant from the clock when none is given", async () => {
    await atInstant("2026-12-31T22:30:00Z", () => {
      expect(companyDay()).toBe("2027-01-01");
      expect(issueStamp()).toEqual({ at: new Date("2026-12-31T22:30:00Z"), zone: "Europe/Helsinki", year: 2027 });
      // An organisation's own invoice in its zone (F1): still 2026 in Lisbon.
      expect(issueStamp("Europe/Lisbon").year).toBe(2026);
      // The sellers' report is for the company's year before this one.
      expect(defaultReportYear()).toBe(2026);
    });
  });

  it("names a document's time with the company's zone", () => {
    expect(companyDateTime(new Date("2026-12-03T12:05:00Z"))).toBe("2026-12-03 14:05 Europe/Helsinki (UTC+02:00)");
    expect(companyDateTime(new Date("2027-07-01T12:05:00Z"))).toBe("2027-07-01 15:05 Europe/Helsinki (UTC+03:00)");
  });

  it("dates an invoice from before (zone UTC) as it was printed, a new one in its zone", () => {
    const at = new Date("2026-12-31T23:30:00Z");
    expect(documentDay("UTC", at)).toBe("2026-12-31");
    expect(documentDay("Europe/Helsinki", at)).toBe("2027-01-01 (Europe/Helsinki)");
  });

  it("opens a month for its commission invoice at its end in Helsinki (F2), and bounds it by its neighbours", () => {
    expect(iso(commissionIssuableFrom("2026-12"))).toBe("2026-12-31T22:00:00.000Z");
    expect(commissionIssuableDay("2026-12")).toBe("2027-01-01");
    expect(commissionIssuable("2026-12", new Date("2026-12-31T21:59:59.999Z"))).toBe(false);
    expect(commissionIssuable("2026-12", new Date("2026-12-31T22:00:00Z"))).toBe(true);
    // November issued in Paris before Z5 ends at 23:00Z; Helsinki's December starts at 22:00Z: December starts at 23:00Z.
    const parisNovember = { start: new Date("2026-10-31T23:00:00Z"), next: new Date("2026-11-30T23:00:00Z") };
    const december = openPeriod("2026-12", new Map([["2026-11", parisNovember]]));
    expect([iso(december.start), iso(december.next)]).toEqual(["2026-11-30T23:00:00.000Z", "2026-12-31T22:00:00.000Z"]);
    // December issued in Paris, November not: November runs up to Paris's December, the hour between included.
    const parisDecember = { start: new Date("2026-11-30T23:00:00Z"), next: new Date("2026-12-31T23:00:00Z") };
    const november = openPeriod("2026-11", new Map([["2026-12", parisDecember]]));
    expect([iso(november.start), iso(november.next)]).toEqual(["2026-10-31T22:00:00.000Z", "2026-11-30T23:00:00.000Z"]);
  });
});

describe("the company's numbers", () => {
  it("numbers in the year of the document's date: none twice, none skipped over New Year's Eve", async () => {
    const scope = `z5-test:${randomUUID()}`;
    const draw = (at: string) => atInstant(at, () => nextNumber(sql(), scope, "T", issueStamp().year));
    try {
      expect(await draw("2026-12-31T21:59:00Z")).toBe("T-2026-00001");
      expect(await draw("2026-12-31T21:59:59Z")).toBe("T-2026-00002");
      // 23:00 in Paris, 00:00 in Helsinki: the new year's first number.
      expect(await draw("2026-12-31T22:00:00Z")).toBe("T-2027-00001");
      expect(await draw("2026-12-31T22:30:00Z")).toBe("T-2027-00002");
    } finally {
      await sql()`delete from marketplace_invoice_numbers where scope = ${scope}`;
    }
  });
});

describe("the commission invoices over the move from Paris to Helsinki", () => {
  it("keeps the period an invoice from before summed: the trigger takes it from the inserting session", async () => {
    const s = await agency();
    await issuedInParis(s.tenantId, "2026-11", 110);
    const p = await periodOf(s.tenantId, "2026-11");
    expect([iso(p!.periodStart), iso(p!.periodEnd), p!.timeZone]).toEqual([
      "2026-10-31T23:00:00.000Z",
      "2026-11-30T23:00:00.000Z",
      "UTC", // A historical insert omitting the zone uses the public database default.
    ]);
  });

  it("sums the hour after a Paris month once: in the Paris invoice, not again in Helsinki's next month", async () => {
    const s = await agency();
    await sale(s, "2026-11-15T10:00:00Z", 100);
    await sale(s, "2026-11-30T22:30:00Z", 10); // 23:30 Paris (November), 00:30 Helsinki (December)
    await sale(s, "2026-12-10T10:00:00Z", 1000);
    await sale(s, "2026-12-31T21:30:00Z", 7); // 23:30 Helsinki: still December
    await sale(s, "2026-12-31T22:30:00Z", 3); // 00:30 Helsinki: January
    await issuedInParis(s.tenantId, "2026-11", 110);
    for (const zone of SESSION_ZONES) {
      const months = await atInstant("2026-12-31T21:30:00Z", () => commissionMonths(sqlIn(zone), s.tenantId));
      expect({ zone, months: months.map((m) => [m.month, m.grossCents, m.issuable, m.issuableFrom]) }).toEqual({
        zone,
        months: [
          ["2027-01", 3, false, "2027-02-01"],
          ["2026-12", 1007, false, "2027-01-01"],
          ["2026-11", 110, false, null],
        ],
      });
    }
    // Before the month is over in Helsinki nothing is issued; then once, whichever session asks.
    expect(await atInstant("2026-12-31T21:59:59Z", () => issueCommissionInvoice(sql(), s.tenantId, "2026-12"))).toBe(
      null,
    );
    const first = await atInstant("2027-01-05T12:00:00Z", () =>
      issueCommissionInvoice(sqlIn("Pacific/Auckland"), s.tenantId, "2026-12"),
    );
    const again = await atInstant("2027-01-05T12:00:00Z", () =>
      issueCommissionInvoice(sqlIn("UTC"), s.tenantId, "2026-12"),
    );
    expect(again).toEqual(first);
    const december = await periodOf(s.tenantId, "2026-12");
    expect(december).toMatchObject({ grossCents: 1007, timeZone: "Europe/Helsinki" });
    expect(december!.number).toMatch(/^COM-2027-\d{5}$/);
    expect([iso(december!.periodStart), iso(december!.periodEnd)]).toEqual([
      "2026-11-30T23:00:00.000Z",
      "2026-12-31T22:00:00.000Z",
    ]);
  });

  it("leaves no hour out when an old month is invoiced after the move, before or after its neighbours", async () => {
    // October issued in Paris; November and December after the move.
    const a = await agency();
    await sale(a, "2026-10-15T10:00:00Z", 5);
    await sale(a, "2026-10-31T22:30:00Z", 7); // Paris October, Helsinki November
    await sale(a, "2026-11-15T10:00:00Z", 11);
    await sale(a, "2026-11-30T22:30:00Z", 13); // Paris November, Helsinki December
    await issuedInParis(a.tenantId, "2026-10", 12);
    await atInstant("2027-01-05T12:00:00Z", async () => {
      await issueCommissionInvoice(sql(), a.tenantId, "2026-11");
      await issueCommissionInvoice(sql(), a.tenantId, "2026-12");
    });
    expect((await periodOf(a.tenantId, "2026-11"))!.grossCents).toBe(11);
    expect((await periodOf(a.tenantId, "2026-12"))!.grossCents).toBe(13);

    // December issued in Paris before the move, November after it: the hour between goes to November.
    const b = await agency();
    await sale(b, "2026-11-10T10:00:00Z", 3);
    await sale(b, "2026-11-30T22:30:00Z", 4); // Helsinki December, but before Paris's December
    await sale(b, "2026-12-10T10:00:00Z", 50);
    await issuedInParis(b.tenantId, "2026-12", 50);
    const months = await atInstant("2027-01-05T12:00:00Z", () => commissionMonths(sql(), b.tenantId));
    expect(months.map((m) => [m.month, m.grossCents, m.number === null])).toEqual([
      ["2026-12", 50, false],
      ["2026-11", 7, true],
    ]);
    await atInstant("2027-01-05T12:00:00Z", () => issueCommissionInvoice(sql(), b.tenantId, "2026-11"));
    const november = await periodOf(b.tenantId, "2026-11");
    expect([november!.grossCents, iso(november!.periodEnd)]).toEqual([7, "2026-11-30T23:00:00.000Z"]);
  });
});

describe("the company's reports", () => {
  it("counts a sale in the company's quarter and year", async () => {
    const s = await agency();
    await sale(s, "2027-06-30T20:30:00Z", 1); // 23:30 Helsinki: second quarter
    await sale(s, "2027-06-30T21:30:00Z", 2); // 00:30 Helsinki: third quarter (23:30 in Paris)
    await sale(s, "2027-12-31T21:30:00Z", 4); // 23:30 Helsinki: 2027
    await sale(s, "2027-12-31T22:30:00Z", 8); // 00:30 Helsinki: 2028
    for (const zone of SESSION_ZONES) {
      const report = await atInstant("2028-02-01T12:00:00Z", () => sellerReport(sqlIn(zone), 2027, s.tenantId));
      expect({
        zone,
        currentYear: report.currentYear,
        gross: report.sellers[0]!.quarters.map((q) => q.grossCents),
      }).toEqual({ zone, currentYear: 2028, gross: [0, 10, 20, 40] });
    }
  });
});

describe("an organisation's own invoice (ADR 0535 addendum Z6)", () => {
  it("names an offer's paid period in the invoice's zone, whatever the session's; invoices from before as they were", async () => {
    // 1 December 03:00Z is still 30 November in New York; in Paris and Auckland it is the 1st.
    const day = async (session: string, invoiceZone: string) =>
      (
        await sqlIn(session)<{ day: string }[]>`
          select ${periodDaySql(sqlIn(session), "x.period_start")} as day
          from (values (${invoiceZone}::text)) as i(time_zone), (values ('2026-12-01T03:00:00Z'::timestamptz)) as x(period_start)`
      )[0]!.day;
    for (const session of SESSION_ZONES) expect(await day(session, "America/New_York")).toBe("2026-11-30");
    expect(await day("Europe/Paris", "Asia/Tokyo")).toBe("2026-12-01");
    expect(await day("Europe/Paris", "UTC")).toBe("2026-12-01");
  });
});
