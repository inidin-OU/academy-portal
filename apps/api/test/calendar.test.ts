import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type {
  AuthResponse,
  Booking,
  CalendarFeedCreated,
  LiveSession,
  MyCalendarView,
  OutlookCalendarView,
} from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, waitMs, type TestContext } from "./helpers.js";
import type { Mail, MemoryMailer } from "../src/mail/mailer.js";
import { calendarIcs, fold, sequenceNow } from "../src/calendar/ics.js";

let ctx: TestContext;
let microsoft: Server;
const txt = new Map<string, string[]>();
/** What the Microsoft stand-in was asked to do with calendars. */
const graph: { method: string; mailbox: string; eventId?: string; body?: Record<string, unknown> }[] = [];
let refuse = false;

beforeAll(async () => {
  microsoft = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
    });
    req.on("end", () => {
      const url = new URL(req.url!, "http://x");
      const json = (status: number, b: unknown) =>
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(b));
      if (url.pathname.endsWith("/oauth2/v2.0/token"))
        return json(200, { access_token: "graph-token", expires_in: 3600 });
      if (req.headers.authorization !== "Bearer graph-token") return json(401, {});
      if (refuse) return json(403, { error: { code: "ErrorAccessDenied", message: "Access is denied." } });
      const made = /^\/v1\.0\/users\/([^/]+)\/calendar\/events$/.exec(url.pathname);
      if (made && req.method === "POST") {
        const eventId = `ev-${graph.length + 1}`;
        graph.push({ method: "POST", mailbox: decodeURIComponent(made[1]!), eventId, body: JSON.parse(raw) });
        return json(201, { id: eventId });
      }
      const one = /^\/v1\.0\/users\/([^/]+)\/events\/([^/]+)$/.exec(url.pathname);
      if (one && (req.method === "PATCH" || req.method === "DELETE")) {
        graph.push({
          method: req.method,
          mailbox: decodeURIComponent(one[1]!),
          eventId: decodeURIComponent(one[2]!),
          ...(raw ? { body: JSON.parse(raw) } : {}),
        });
        return req.method === "DELETE" ? res.writeHead(204).end() : json(200, { id: one[2] });
      }
      return json(404, {});
    });
  });
  await new Promise<void>((resolve) => microsoft.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(microsoft.address() as AddressInfo).port}`;
  ctx = await createTestApp({ msGraph: { loginUrl: base, graphUrl: base } });
  ctx.services.dns.resolveTxt = async (name) => {
    const v = txt.get(name);
    if (!v) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
    return v.map((x) => [x]);
  };
});
afterAll(async () => {
  await ctx.close();
  microsoft.closeAllConnections();
  await new Promise((r) => microsoft.close(r));
});

const call = (
  user: AuthResponse | null,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  payload?: object,
) => ctx.app.inject({ method, url, headers: user ? bearer(user.token) : {}, ...(payload ? { payload } : {}) });
const inDays = (d: number) => new Date(Date.now() + d * 24 * 3600_000).toISOString();
const mailer = () => ctx.services.mailer as MemoryMailer;
/** The newest mail to someone with this subject, once it has gone out. */
async function mailTo(email: string, subject: RegExp): Promise<Mail> {
  await expect
    .poll(() => mailer().sent.some((m) => m.to === email.toLowerCase() && subject.test(m.subject)), {
      timeout: waitMs(5000),
    })
    .toBe(true);
  return [...mailer().sent].reverse().find((m) => m.to === email.toLowerCase() && subject.test(m.subject))!;
}
/** The calendar file with folded lines joined again, as calendars read it. */
const ics = (m: Mail) => String(m.attachments?.[0]?.content ?? "").replace(/\r\n /g, "");
const sequenceOf = (body: string) => Number(/SEQUENCE:(\d+)/.exec(body)?.[1]);

async function planned(owner: AuthResponse & { slug: string }) {
  const trainer = await addUser(ctx.app, owner, "trainer");
  const res = await call(trainer, "POST", "/v1/live-sessions", {
    title: "Brandschutz",
    description: "Jährliche Unterweisung",
    scheduledStart: inDays(3),
  });
  expect(res.statusCode, res.body).toBe(201);
  return { trainer, session: res.json().session as LiveSession };
}

describe("calendar files (ADR 0091)", () => {
  it("folds long lines without breaking a character", () => {
    const line = `SUMMARY:${"Ä".repeat(60)}`;
    const folded = fold(line);
    expect(folded.split("\r\n ").every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
    expect(folded.replace(/\r\n /g, "")).toBe(line);
    const body = calendarIcs(
      [{ uid: "a@academy", title: "x", description: "", start: new Date(), end: new Date(), url: "https://x" }],
      { method: "PUBLISH", sequence: 7 },
    );
    expect(body).toContain("SEQUENCE:7");
    expect(sequenceNow(Date.UTC(2026, 0, 1, 0, 0, 10))).toBe(10);
  });

  it("invites people when they register and updates the same entry when the session moves", async () => {
    const owner = await signup(ctx.app);
    const { trainer, session } = await planned(owner);
    const learner = await addUser(ctx.app, owner, "student");
    expect((await call(learner, "POST", `/v1/live-sessions/${session.id}/register`, {})).statusCode).toBe(200);

    const invited = await mailTo(learner.user.email, /Brandschutz/);
    expect(invited.attachments?.[0]?.contentType).toContain("method=REQUEST");
    const first = ics(invited);
    expect(first).toContain("METHOD:REQUEST");
    expect(first).toContain(`UID:${session.id}@academy`);
    expect(first).toMatch(/ORGANIZER;CN="[^"]*":mailto:\S+@\S+/);
    expect(first).toContain(`mailto:${learner.user.email}`);
    expect(invited.text).toContain("calendar entry is attached");

    // A new time reaches everyone registered, as the same entry with a higher sequence.
    const later = new Date(Date.now() + 5 * 24 * 3600_000);
    later.setUTCSeconds(0, 0);
    await new Promise((r) => setTimeout(r, 1100));
    expect(
      (await call(trainer, "PATCH", `/v1/live-sessions/${session.id}`, { scheduledStart: later.toISOString() }))
        .statusCode,
    ).toBe(200);
    const moved = await mailTo(learner.user.email, /^Changed: Brandschutz/);
    const second = ics(moved);
    expect(second).toContain(`UID:${session.id}@academy`);
    expect(second).toContain(
      `DTSTART:${later
        .toISOString()
        .replace(/[-:]/g, "")
        .replace(/\.\d{3}/, "")}`,
    );
    expect(sequenceOf(second)).toBeGreaterThan(sequenceOf(first));

    // Calling it off takes it out again.
    expect((await call(trainer, "POST", `/v1/live-sessions/${session.id}/cancel`)).statusCode).toBe(200);
    const cancelled = await mailTo(learner.user.email, /^Cancelled: Brandschutz/);
    expect(ics(cancelled)).toContain("METHOD:CANCEL");
    expect(cancelled.text).toContain("removes the appointment");
  });

  it("mails both people of a mentoring booking with the invitation, and the cancellation", async () => {
    const owner = await signup(ctx.app);
    const mentor = await addUser(ctx.app, owner, ["trainer", "mentor"]);
    const mentee = await addUser(ctx.app, owner, "student");
    await call(mentor, "PUT", "/v1/mentors/me", { headline: "Coach", expertise: ["k8s.pods"] });
    const [slot] = (
      await call(mentor, "POST", "/v1/mentors/me/slots", { startsAt: inDays(2), durationMinutes: 30 })
    ).json().slots;
    const booking = (await call(mentee, "POST", "/v1/bookings", { slotId: slot.id, topic: "Pods" })).json()
      .booking as Booking;
    for (const p of [mentor, mentee]) {
      const m = await mailTo(p.user.email, /^Mentoring booked/);
      expect(ics(m)).toContain(`UID:${booking.id}@academy`);
      expect(ics(m)).toContain("METHOD:REQUEST");
    }
    await call(mentee, "POST", `/v1/bookings/${booking.id}/cancel`);
    expect(ics(await mailTo(mentor.user.email, /^Mentoring cancelled/))).toContain("METHOD:CANCEL");
  });

  it("gives each person a feed of their appointments, behind a secret address they can replace", async () => {
    const owner = await signup(ctx.app);
    const { session } = await planned(owner);
    const learner = await addUser(ctx.app, owner, "student");
    await call(learner, "POST", `/v1/live-sessions/${session.id}/register`, {});
    expect(((await call(learner, "GET", "/v1/me/calendar")).json().calendar as MyCalendarView).feed).toBeNull();

    const feed = (await call(learner, "POST", "/v1/me/calendar/feed")).json().feed as CalendarFeedCreated;
    expect(feed.webcal.startsWith("webcal://")).toBe(true);
    const path = new URL(feed.url).pathname;
    const res = await call(null, "GET", path);
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/calendar");
    expect(res.body).toContain("METHOD:PUBLISH");
    expect(res.body).toContain(`UID:${session.id}@academy`);
    expect(res.body).toContain("X-WR-CALNAME:");
    expect(
      ((await call(learner, "GET", "/v1/me/calendar")).json().calendar as MyCalendarView).feed?.lastReadAt,
    ).not.toBeNull();

    // Someone else's feed shows only their own appointments.
    const other = await addUser(ctx.app, owner, "student");
    const theirs = (await call(other, "POST", "/v1/me/calendar/feed")).json().feed as CalendarFeedCreated;
    expect((await call(null, "GET", new URL(theirs.url).pathname)).body).not.toContain(session.id);

    // A guessed or replaced address finds nothing.
    expect((await call(null, "GET", path.replace(/[A-Za-z0-9_-]{8}\.ics$/, "AAAAAAAA.ics"))).statusCode).toBe(404);
    const renewed = (await call(learner, "POST", "/v1/me/calendar/feed")).json().feed as CalendarFeedCreated;
    expect((await call(null, "GET", path)).statusCode).toBe(404);
    expect((await call(null, "GET", new URL(renewed.url).pathname)).statusCode).toBe(200);
    await call(learner, "DELETE", "/v1/me/calendar/feed");
    expect((await call(null, "GET", new URL(renewed.url).pathname)).statusCode).toBe(404);

    // Signing out everywhere ends the feed's address too.
    const again = (await call(other, "POST", "/v1/me/calendar/feed")).json().feed as CalendarFeedCreated;
    expect((await call(null, "GET", new URL(again.url).pathname)).statusCode).toBe(200);
    expect((await call(other, "POST", "/v1/me/sign-out-everywhere")).statusCode).toBe(204);
    expect((await call(null, "GET", new URL(again.url).pathname)).statusCode).toBe(404);
  });

  // A new password ends the feed's address too, not only signing out everywhere.
  it("ends the feed's address when the password changes; a new feed works", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const first = await call(learner, "PUT", "/v1/me/password", { password: "Calendar pass phrase 7!" });
    expect(first.statusCode, first.body).toBe(200);
    const signedIn = first.json() as AuthResponse;
    const old = (await call(signedIn, "POST", "/v1/me/calendar/feed")).json().feed as CalendarFeedCreated;
    expect((await call(null, "GET", new URL(old.url).pathname)).statusCode).toBe(200);

    const changed = await call(signedIn, "PUT", "/v1/me/password", {
      current: "Calendar pass phrase 7!",
      password: "Another calendar phrase 8!",
    });
    expect(changed.statusCode, changed.body).toBe(200);
    expect((await call(null, "GET", new URL(old.url).pathname)).statusCode).toBe(404);

    const created = await call(changed.json() as AuthResponse, "POST", "/v1/me/calendar/feed");
    expect(created.statusCode, created.body).toBeLessThan(300);
    const renewed = created.json().feed as CalendarFeedCreated;
    expect(renewed.url).not.toBe(old.url);
    expect((await call(null, "GET", new URL(renewed.url).pathname)).statusCode).toBe(200);
    const [n] = await ctx.services.sql<
      { count: number }[]
    >`select count(*)::int from calendar_feeds where user_id = ${learner.user.id}`;
    expect(n!.count).toBe(1);
  });

  it("writes appointments straight into Outlook where the organisation set it up, and mails no file then", async () => {
    const owner = await signup(ctx.app);
    const c = (
      await call(owner, "POST", "/v1/admin/sso/connections", {
        provider: "microsoft",
        name: "Entra",
        directoryId: randomUUID(),
        clientId: randomUUID(),
        clientSecret: "secret-1234",
      })
    ).json().connection;
    const domain = `${owner.slug}.test`;
    const record = (await call(owner, "POST", `/v1/admin/sso/connections/${c.id}/domains`, { domain })).json()
      .connection.domains[0].record;
    txt.set(record.name, [record.value]);
    await call(owner, "POST", `/v1/admin/sso/connections/${c.id}/domains/${domain}/verify`);
    await ctx.services.sql`update sso_connections set active = true where id = ${c.id}`;

    const learner = await addUser(ctx.app, owner, "student");
    expect((await call(learner, "PUT", "/v1/admin/outlook", { connectionId: c.id })).statusCode).toBe(403);
    const saved = (await call(owner, "PUT", "/v1/admin/outlook", { connectionId: c.id })).json()
      .outlook as OutlookCalendarView;
    expect(saved.setup?.connectionId).toBe(c.id);
    expect(saved.permission).toBe("Calendars.ReadWrite");
    expect(((await call(learner, "GET", "/v1/me/calendar")).json().calendar as MyCalendarView).outlook).toBe(true);

    // The administrator's test makes an entry and takes it out again.
    expect((await call(owner, "POST", "/v1/admin/outlook/test")).statusCode).toBe(200);
    expect(graph.filter((g) => g.mailbox === owner.user.email).map((g) => g.method)).toEqual(["POST", "DELETE"]);

    const { trainer, session } = await planned(owner);
    await call(learner, "POST", `/v1/live-sessions/${session.id}/register`, {});
    const registered = await mailTo(learner.user.email, /Brandschutz/);
    expect(registered.attachments ?? []).toEqual([]);
    expect(registered.text).toContain("in your Outlook calendar");
    const made = graph.find((g) => g.mailbox === learner.user.email && g.method === "POST")!;
    expect(made.body).toMatchObject({ subject: "Brandschutz", showAs: "busy", start: { timeZone: "UTC" } });

    // A change updates that entry, a cancellation deletes it.
    await call(trainer, "PATCH", `/v1/live-sessions/${session.id}`, { title: "Brandschutz 2027" });
    await mailTo(learner.user.email, /^Changed: Brandschutz 2027/);
    expect(graph.find((g) => g.method === "PATCH" && g.eventId === made.eventId)?.body).toMatchObject({
      subject: "Brandschutz 2027",
    });
    await call(trainer, "POST", `/v1/live-sessions/${session.id}/cancel`);
    const off = await mailTo(learner.user.email, /^Cancelled: Brandschutz 2027/);
    expect(off.text).toContain("removed from your Outlook calendar");
    expect(graph.some((g) => g.method === "DELETE" && g.eventId === made.eventId)).toBe(true);

    // When Outlook refuses, the invitation goes by mail and administrators see why.
    refuse = true;
    const next = await planned(owner);
    await call(learner, "POST", `/v1/live-sessions/${next.session.id}/register`, {});
    await expect
      .poll(
        () =>
          mailer().sent.filter(
            (m) => m.to === learner.user.email && /Brandschutz/.test(m.subject) && m.attachments?.length,
          ).length,
        { timeout: waitMs(5000) },
      )
      .toBeGreaterThan(0);
    refuse = false;
    const view = (await call(owner, "GET", "/v1/admin/outlook")).json().outlook as OutlookCalendarView;
    expect(view.setup?.lastError).toContain("403");
  });
});
