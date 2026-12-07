import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addUser, createTestApp, signup, type TestContext } from "./helpers.js";
import {
  livePeople,
  MAX_TRIES,
  sendMaintenanceLiveMails,
  type MaintenanceMailDeps,
} from "../src/ops/maintenance-mail.js";
import type { Mail } from "../src/mail/mailer.js";

/*
 * The live sessions' notices of a maintenance window (ADR 0284): the host, the
 * presenters and the registered participants of each live session in an announced window's time get
 * one mail per window listing their sessions; nobody of a session outside it, nobody twice, and a move
 * that brings a further session in tells its people too. The test database holds other tests' rows,
 * so this checks what the rounds do for this file's people and window.
 */
let ctx: TestContext;
const sent: Mail[] = [];
let deps: MaintenanceMailDeps;
let windowId: string;
let tenantId: string;
const emails: Record<"host" | "presenter" | "guest" | "outside", string> = {
  host: "",
  presenter: "",
  guest: "",
  outside: "",
};
let later: string;
/** People of the window's sessions who are not told: left, suspended, an LMS guest, of a cancelled session. */
const excluded: Record<"left" | "blocked" | "lmsGuest" | "cancelledGuest", string> = {
  left: "",
  blocked: "",
  lmsGuest: "",
  cancelledGuest: "",
};

const ours = () => sent.filter((m) => Object.values(emails).includes(m.to));

beforeAll(async () => {
  ctx = await createTestApp();
  const sql = ctx.services.sql;
  const owner = await signup(ctx.app);
  tenantId = owner.user.tenantId;
  const host = await addUser(ctx.app, owner, "trainer");
  const presenter = await addUser(ctx.app, owner, "trainer");
  const guest = await addUser(ctx.app, owner, "student");
  const outside = await addUser(ctx.app, owner, "student");
  emails.host = host.user.email;
  emails.presenter = presenter.user.email;
  emails.guest = guest.user.email;
  emails.outside = outside.user.email;
  deps = {
    sql,
    mailer: { send: async (m) => void sent.push(m) },
    webUrl: "https://portal.example.test",
    log: { error: () => {} },
  };

  // A window far ahead, so no other test's window or session meets it.
  const [w] = await sql<{ id: string }[]>`
    insert into maintenance_windows (starts_at, planned_end_at, reason, public_note, announced_at, created_by)
    values (now() + interval '400 days', now() + interval '400 days 2 hours', 'live mail test', '{}'::jsonb, now(), 'mail@example.test')
    returning id`;
  windowId = w!.id;
  const session = async (title: string, at: string, hostId: string) =>
    (
      await sql<{ id: string }[]>`
    insert into live_sessions (tenant_id, title, scheduled_start, duration_minutes, host_id)
    values (${tenantId}, ${title}, now() + ${at}::interval, 60, ${hostId}) returning id`
    )[0]!.id;
  const inside = await session("Kubernetes Q&A", "400 days 30 minutes", host.user.id);
  await sql`insert into live_session_presenters (tenant_id, session_id, user_id) values (${tenantId}, ${inside}, ${presenter.user.id})`;
  await sql`insert into live_registrations (tenant_id, session_id, user_id, source) values (${tenantId}, ${inside}, ${guest.user.id}, 'invite')`;
  // Not told: a registration given up, a suspended person, an LMS guest's address, and a cancelled session's participant.
  const left = await addUser(ctx.app, owner, "student");
  await sql`insert into live_registrations (tenant_id, session_id, user_id, source, status) values (${tenantId}, ${inside}, ${left.user.id}, 'invite', 'cancelled')`;
  const blocked = await addUser(ctx.app, owner, "student");
  await sql`insert into live_registrations (tenant_id, session_id, user_id, source) values (${tenantId}, ${inside}, ${blocked.user.id}, 'invite')`;
  await sql`update users set suspended_at = now() where id = ${blocked.user.id}`;
  const lms = await addUser(ctx.app, owner, "student");
  const lmsAddress = `lti-${lms.user.id.slice(0, 8)}@lti.invalid`;
  await sql`update accounts set email = ${lmsAddress} where id = (select account_id from users where id = ${lms.user.id})`;
  await sql`update users set email = ${lmsAddress} where id = ${lms.user.id}`;
  await sql`insert into live_registrations (tenant_id, session_id, user_id, source) values (${tenantId}, ${inside}, ${lms.user.id}, 'invite')`;
  const cancelledGuest = await addUser(ctx.app, owner, "student");
  const dropped = await session("Called off", "400 days 45 minutes", host.user.id);
  await sql`insert into live_registrations (tenant_id, session_id, user_id, source) values (${tenantId}, ${dropped}, ${cancelledGuest.user.id}, 'invite')`;
  await sql`update live_sessions set status = 'cancelled', cancelled_at = now() where id = ${dropped}`;
  excluded.left = left.user.email;
  excluded.blocked = blocked.user.email;
  excluded.lmsGuest = lmsAddress;
  excluded.cancelledGuest = cancelledGuest.user.email;
  // A session the day after: its participant isn't told.
  const after = await session("The day after", "401 days", host.user.id);
  await sql`insert into live_registrations (tenant_id, session_id, user_id, source) values (${tenantId}, ${after}, ${outside.user.id}, 'invite')`;
  later = after;
}, 120_000);
afterAll(async () => {
  if (windowId)
    await ctx.services
      .sql`update maintenance_windows set cancelled_at = coalesce(cancelled_at, now()), cancelled_by = 'test' where id = ${windowId}`;
  await ctx?.close();
});

describe("maintenance mails for live sessions", { timeout: 120_000 }, () => {
  it("tells the host, the presenter and the registered participant of a session in the window, once", async () => {
    const w = (
      await ctx.services.sql<
        { id: string; startsAt: Date; plannedEndAt: Date }[]
      >`select id, starts_at, planned_end_at from maintenance_windows where id = ${windowId}`
    )[0]!;
    const people = await livePeople(ctx.services.sql, { ...w, lockStart: null });
    expect(people.map((p) => p.email).sort()).toEqual([emails.guest, emails.host, emails.presenter].sort());
    expect(people.find((p) => p.email === emails.host)).toMatchObject({ hosts: true });
    expect(people.find((p) => p.email === emails.presenter)).toMatchObject({ hosts: true });
    expect(people.find((p) => p.email === emails.guest)).toMatchObject({ hosts: false });

    for (let i = 0; i < 20 && ours().length < 3; i++) await sendMaintenanceLiveMails(deps, 25);
    const mine = ours();
    expect(mine.map((m) => m.to).sort()).toEqual([emails.guest, emails.host, emails.presenter].sort());
    const hostMail = mine.find((m) => m.to === emails.host)!;
    expect(hostMail.subject).toMatch(
      /live session|Live-Sitzung|session en direct|sesión en directo|sessione dal vivo|otseseanss/,
    );
    expect(hostMail.text).toContain("Kubernetes Q&A");
    expect(hostMail.text).not.toContain("The day after");
    expect(hostMail.text).toMatch(/move it to another time or cancel it|verschieben Sie sie/);
    expect(mine.find((m) => m.to === emails.guest)!.text).toMatch(/up to its host|entscheidet ihre Leitung/);

    const [n] = await ctx.services.sql<{ count: number }[]>`
      select count(*)::int from maintenance_notices where window_id = ${windowId} and kind = 'live_affected' and sent_at is not null`;
    expect(n!.count).toBe(3);
    // Nobody who left, is suspended, came from an LMS or registered for a cancelled session.
    expect(sent.filter((m) => Object.values(excluded).includes(m.to))).toEqual([]);
    const [none] = await ctx.services.sql<{ count: number }[]>`
      select count(*)::int from maintenance_notices n join accounts a on a.id = n.account_id
      where n.window_id = ${windowId} and a.email = any(${Object.values(excluded)}::text[])`;
    expect(none!.count).toBe(0);
    // Nobody twice.
    sent.length = 0;
    for (let i = 0; i < 5; i++) await sendMaintenanceLiveMails(deps, 25);
    expect(ours()).toEqual([]);
  });

  it("tells the people of a session a move brings into the window", async () => {
    sent.length = 0;
    await ctx.services
      .sql`update maintenance_windows set planned_end_at = starts_at + interval '1 day 2 hours', changed_at = now() where id = ${windowId}`;
    for (let i = 0; i < 20 && !ours().some((m) => m.to === emails.outside); i++)
      await sendMaintenanceLiveMails(deps, 25);
    expect(ours().map((m) => m.to)).toEqual([emails.outside]);
    expect(ours()[0]!.text).toContain("The day after");
    expect(later).toBeTruthy();
  });

  // The relay was down for a minute and the mail failed: it used to stay unsent.
  it("tries a failed mail again after a pause once the relay is back, and sends it once", async () => {
    const sql = ctx.services.sql;
    const tried: string[] = [];
    let down = true;
    const flaky: MaintenanceMailDeps = {
      ...deps,
      mailer: {
        send: async (m) => {
          tried.push(m.to);
          if (down) throw new Error("connect ECONNREFUSED 127.0.0.1:11025");
          sent.push(m);
        },
      },
    };
    const [w] = await sql<{ id: string }[]>`
      insert into maintenance_windows (starts_at, planned_end_at, reason, public_note, announced_at, created_by)
      values (now() + interval '600 days', now() + interval '600 days 2 hours', 'live mail retry test', '{}'::jsonb, now(), 'mail@example.test')
      returning id`;
    const hostId = (
      await sql<{ id: string }[]>`
      select u.id from users u join accounts a on a.id = u.account_id where a.email = ${emails.host} and u.tenant_id = ${tenantId}`
    )[0]!.id;
    await sql`insert into live_sessions (tenant_id, title, scheduled_start, duration_minutes, host_id)
      values (${tenantId}, 'Retry Q&A', now() + interval '600 days 30 minutes', 30, ${hostId})`;
    const notice = async () => sql<{ sentAt: Date | null; error: string | null; attempts: number }[]>`
      select sent_at, error, attempts from maintenance_notices where window_id = ${w!.id} and kind = 'live_affected'`;
    const hostTries = () => tried.filter((t) => t === emails.host).length;
    const hostMails = () => ours().filter((m) => m.to === emails.host && m.text.includes("Retry Q&A")).length;
    try {
      sent.length = 0;
      await sendMaintenanceLiveMails(flaky, 25);
      expect(hostTries()).toBe(1);
      expect([...(await notice())]).toEqual([
        expect.objectContaining({ sentAt: null, error: expect.stringContaining("ECONNREFUSED"), attempts: 1 }),
      ]);

      // The relay is back, but the pause after the failure isn't over: no try in this round.
      down = false;
      await sendMaintenanceLiveMails(flaky, 25);
      expect(hostTries()).toBe(1);

      // Past the pause: the next round sends it, exactly once, and notes it as sent.
      await sql`update maintenance_notices set tried_at = tried_at - interval '31 seconds' where window_id = ${w!.id}`;
      for (let i = 0; i < 3; i++) await sendMaintenanceLiveMails(flaky, 25);
      expect(hostMails()).toBe(1);
      expect([...(await notice())]).toEqual([
        expect.objectContaining({ sentAt: expect.any(Date), error: null, attempts: 0 }),
      ]);
      await sql`update maintenance_notices set tried_at = tried_at - interval '2 days' where window_id = ${w!.id}`;
      await sendMaintenanceLiveMails(flaky, 25);
      expect(hostMails()).toBe(1);
      expect(hostTries()).toBe(2);

      // A relay that stays down: MAX_TRIES tries, then the mail stays failed for the console.
      down = true;
      await sql`delete from maintenance_notices where window_id = ${w!.id}`;
      for (let i = 0; i < MAX_TRIES + 2; i++) {
        await sendMaintenanceLiveMails(flaky, 25);
        await sql`update maintenance_notices set tried_at = tried_at - interval '2 hours' where window_id = ${w!.id}`;
      }
      expect(hostTries()).toBe(2 + MAX_TRIES);
      expect([...(await notice())]).toEqual([
        expect.objectContaining({ sentAt: null, error: expect.stringContaining("ECONNREFUSED"), attempts: MAX_TRIES }),
      ]);
    } finally {
      await sql`update maintenance_windows set cancelled_at = now(), cancelled_by = 'test' where id = ${w!.id}`;
    }
  });
});
