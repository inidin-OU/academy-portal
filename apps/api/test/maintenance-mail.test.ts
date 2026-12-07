import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, signup, type TestContext } from "./helpers.js";
import { MAX_TRIES, sendMaintenanceMails, windowWhen, type MaintenanceMailDeps } from "../src/ops/maintenance-mail.js";
import type { Mail } from "../src/mail/mailer.js";

/*
 * The maintenance mails (ADR 0284). A round goes through every open window and every account of the
 * database, and the worker's database holds the windows and accounts of the files before this one: so the
 * file takes them out of its rounds first (beforeAll), and the rounds count only its own six accounts.
 */
let ctx: TestContext;
const sent: Mail[] = [];
let deps: MaintenanceMailDeps;
let windowId: string;
/** This file's accounts' addresses. */
const own: string[] = [];

beforeAll(async () => {
  ctx = await createTestApp();
  for (let i = 0; i < 6; i++) own.push(`owner@${(await signup(ctx.app)).slug}.test`);
  deps = {
    sql: ctx.services.sql,
    mailer: { send: async (m) => void sent.push(m) },
    webUrl: "https://portal.example.test",
    log: { error: () => {} },
  };
  const [w] = await ctx.services.sql<{ id: string }[]>`
    insert into maintenance_windows (starts_at, planned_end_at, reason, public_note, announced_at, created_by)
    values (now() + interval '2 days', now() + interval '2 days 90 minutes', 'mail test', ${ctx.services.sql.json({ en: "A big update.", de: "Ein großes Update." })}, now(), 'mail@example.test')
    returning id`;
  windowId = w!.id;
  const sql = ctx.services.sql;
  // Other files' windows leave the rounds: cancelled more than seven days ago is what the rounds pass over
  // (an ended or locked window they pass over already). They would take a round's places first.
  await sql`
    update maintenance_windows set cancelled_at = now() - interval '8 days', cancelled_by = 'maintenance-mail.test'
    where id <> ${windowId} and ended_at is null and locked_at is null
      and (cancelled_at is null or cancelled_at > now() - interval '7 days')`;
  // Other files' accounts: settled for this window's announcement (out of tries, never sent), so they are
  // never told of it, nor of its change or cancellation.
  await sql`
    insert into maintenance_notices (window_id, account_id, kind, sent_at, error, attempts, tried_at)
    select ${windowId}, a.id, 'announced', null, 'not this file', ${MAX_TRIES}, now() from accounts a
    where a.email <> all(${own})
    on conflict do nothing`;
});
afterAll(async () => {
  await ctx.services
    .sql`update maintenance_windows set cancelled_at = coalesce(cancelled_at, now()), cancelled_by = 'test' where id = ${windowId}`;
  await ctx.close();
});

describe("maintenance mails", () => {
  it("names the time in the recipient's zone, and the platform's beside it where it differs (ADR 0535 Z6)", () => {
    const start = new Date("2026-11-14T21:00:00Z");
    const end = new Date("2026-11-14T22:30:00Z");
    // Berlin keeps Paris's clock (the platform's here): nothing beside it.
    const de = windowWhen("de", start, end, "Europe/Berlin");
    expect(de).toContain("14. November 2026");
    expect(de).toContain("22:00–23:30");
    expect(de).not.toContain("(");
    const ny = windowWhen("en", start, end, "America/New_York");
    for (const part of ["14 November 2026", "16:00–17:30", "(22:00–23:30"]) expect(ny).toContain(part);
    // Past midnight the end has its date.
    // The parts, not Intl's whole sentence: weekday names, separators and zone names change with ICU (ADR 0518).
    const late = windowWhen("en", start, new Date("2026-11-14T23:00:00Z"), "Europe/Helsinki");
    for (const part of ["15 November 2026", "01:00", "(22:00–00:00"]) expect(late).toContain(part);
    // An unknown zone falls back to the platform's instead of failing the mail.
    expect(windowWhen("en", start, end, "Nowhere/Land")).toContain("22:00–23:30");
  });

  it("announces once per address, in rounds, and notes every send", async () => {
    const first = await sendMaintenanceMails(deps, 3);
    expect(first).toBe(3);
    const second = await sendMaintenanceMails(deps, 3);
    expect(second).toBe(3);
    const to = sent.map((m) => m.to);
    expect(new Set(to)).toEqual(new Set(own));
    expect(
      sent.every((m) => /maintenance|Wartung|maintenance|mantenimiento|manutenzione|hooldus/i.test(m.subject)),
    ).toBe(true);
    expect(sent[0]!.text).toMatch(/sign out before|melden Sie sich vor/);
    expect(sent[0]!.text).toMatch(/A big update\.|Ein großes Update\./);
    const [n] = await ctx.services.sql<
      { count: number }[]
    >`select count(*)::int from maintenance_notices where window_id = ${windowId} and kind = 'announced' and sent_at is not null`;
    expect(n!.count).toBe(6);
  });

  // A mail that failed while the relay was down used to stay unsent.
  it("tries a failed change mail again after a pause, and tells each address of each change once", async () => {
    const sql = ctx.services.sql;
    const told = new Set(sent.map((m) => m.to));
    let down = true;
    const tries: string[] = [];
    const changes: string[] = [];
    const flaky: MaintenanceMailDeps = {
      ...deps,
      mailer: {
        send: async (m) => {
          if (!told.has(m.to) || !/New time for the Academy's maintenance|Neuer Termin für die Wartung/.test(m.subject))
            return;
          tries.push(m.to);
          if (down) throw new Error("connect ECONNREFUSED 127.0.0.1:11025");
          changes.push(m.to);
        },
      },
    };
    const failed = async () =>
      (
        await sql<{ count: number }[]>`
      select count(*)::int from maintenance_notices where window_id = ${windowId} and kind = 'changed' and sent_at is null and error like '%ECONNREFUSED%'`
      )[0]!.count;

    await sql`update maintenance_windows set planned_end_at = planned_end_at + interval '30 minutes', changed_at = now() where id = ${windowId}`;
    await sendMaintenanceMails(flaky, 50);
    expect(tries).toHaveLength(6);
    expect(await failed()).toBe(6);

    // The relay is back, the pause isn't over: nobody is tried.
    down = false;
    expect(await sendMaintenanceMails(flaky, 50)).toBe(0);
    expect(tries).toHaveLength(6);

    // After the pause: each address once, and never again.
    await sql`update maintenance_notices set tried_at = tried_at - interval '31 seconds' where window_id = ${windowId} and kind = 'changed'`;
    expect(await sendMaintenanceMails(flaky, 50)).toBe(6);
    expect(new Set(changes)).toEqual(told);
    expect(await failed()).toBe(0);
    await sql`update maintenance_notices set tried_at = tried_at - interval '2 days' where window_id = ${windowId} and kind = 'changed'`;
    expect(await sendMaintenanceMails(flaky, 50)).toBe(0);

    // A further change tells them again, once each.
    await sql`update maintenance_windows set planned_end_at = planned_end_at + interval '15 minutes', changed_at = now() where id = ${windowId}`;
    expect(await sendMaintenanceMails(flaky, 50)).toBe(6);
    expect(await sendMaintenanceMails(flaky, 50)).toBe(0);
    expect(changes).toHaveLength(12);
  });

  it("tells only the people told of the window when it is cancelled", async () => {
    const told = new Set(sent.map((m) => m.to));
    sent.length = 0;
    await ctx.services
      .sql`update maintenance_windows set cancelled_at = now(), cancelled_by = 'mail@example.test' where id = ${windowId}`;
    const round = await sendMaintenanceMails(deps, 50);
    expect(round).toBe(6);
    expect(sent.every((m) => told.has(m.to))).toBe(true);
    expect(await sendMaintenanceMails(deps, 50)).toBe(0);
  });
});
