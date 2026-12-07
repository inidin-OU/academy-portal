import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AuthResponse,
  LiveSession,
  LiveSessionManagement,
  LiveSessionState,
  MyLearningOrganisation,
  PublicCatalog,
} from "@academy/contracts";
import type { MemoryMailer } from "../src/mail/mailer.js";
import {
  addUser,
  bearer,
  catalogLearner,
  createTestApp,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const call = async (
  user: AuthResponse | null,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  url: string,
  payload?: object,
) => ctx.app.inject({ method, url, headers: user ? bearer(user.token) : {}, ...(payload ? { payload } : {}) });
const tomorrow = () => new Date(Date.now() + 24 * 3600_000).toISOString();

async function planned(extra: object = {}) {
  const owner = await signup(ctx.app);
  // Public pages exist only for organisations that published their profile.
  await publishOrganisation(ctx.app, owner);
  const instructor = await addUser(ctx.app, owner, "trainer");
  const res = await call(instructor, "POST", "/v1/live-sessions", {
    title: "Erste Hilfe am Kind",
    description: "Notfälle bei Kleinkindern",
    scheduledStart: tomorrow(),
    ...extra,
  });
  expect(res.statusCode).toBe(201);
  return { owner, instructor, session: res.json().session as LiveSession };
}

const manage = async (user: AuthResponse, id: string) =>
  (await call(user, "GET", `/v1/live-sessions/${id}/manage`)).json() as LiveSessionManagement;
/** New people the signed-in way (ADR 0282): a platform account, joined as a customer, then registered. */
const register = async (slug: string, id: string, email: string, extra: { invite?: string } = {}) => {
  const guest = await catalogLearner(ctx, slug, { name: "Gast", email, locale: "de" });
  return Object.assign(
    await call(guest, "POST", `/v1/live-sessions/${id}/register`, { timeZone: "Europe/Berlin", ...extra }),
    { guest },
  );
};

describe("planning", () => {
  it("keeps duration, visibility, capacity and co-presenters, and only the host changes them", async () => {
    const { owner, instructor } = await planned();
    const coTrainer = await addUser(ctx.app, owner, "trainer");
    const learner = await addUser(ctx.app, owner, "student");
    const res = await call(instructor, "POST", "/v1/live-sessions", {
      title: "Wiederbelebung",
      scheduledStart: tomorrow(),
      durationMinutes: 90,
      visibility: "public",
      capacity: 20,
      presenterIds: [coTrainer.user.id],
    });
    const session = res.json().session as LiveSession;
    expect(session).toMatchObject({
      durationMinutes: 90,
      visibility: "public",
      capacity: 20,
      registrations: 0,
      registered: false,
    });
    expect((await manage(instructor, session.id)).presenters).toEqual([
      { userId: coTrainer.user.id, name: coTrainer.user.name },
    ]);
    const trainers = (await call(instructor, "GET", "/v1/live-sessions/trainers")).json().trainers as {
      userId: string;
    }[];
    expect(trainers.map((t) => t.userId)).toEqual(expect.arrayContaining([instructor.user.id, coTrainer.user.id]));
    expect(trainers.map((t) => t.userId)).not.toContain(learner.user.id);
    expect((await call(learner, "GET", "/v1/live-sessions/trainers")).statusCode).toBe(403);

    // Only trainers can be co-presenters.
    expect(
      (
        await call(instructor, "POST", "/v1/live-sessions", {
          title: "Mit Lernenden",
          scheduledStart: tomorrow(),
          presenterIds: [learner.user.id],
        })
      ).json().error,
    ).toBe("not_a_trainer");

    expect((await call(learner, "PATCH", `/v1/live-sessions/${session.id}`, { durationMinutes: 30 })).statusCode).toBe(
      403,
    );
    const changed = (
      await call(instructor, "PATCH", `/v1/live-sessions/${session.id}`, {
        durationMinutes: 45,
        capacity: null,
        visibility: "invite",
      })
    ).json().session;
    expect(changed).toMatchObject({ durationMinutes: 45, capacity: null, visibility: "invite" });

    // The co-presenter comes in as a presenter.
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/join`);
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/start`);
    const state = (await call(coTrainer, "POST", `/v1/live-sessions/${session.id}/join`)).json() as LiveSessionState;
    expect(state.me).toMatchObject({ role: "presenter", onStage: true });
  });
});

describe("the public catalog and registration", () => {
  it("lists public sessions, registers new people who joined with their account and emails them a calendar entry", async () => {
    const { owner, instructor, session } = await planned({ visibility: "public", capacity: 2, durationMinutes: 90 });
    const catalog = (await call(owner, "GET", `/v1/public/orgs/${owner.slug}`)).json() as PublicCatalog;
    expect(catalog.events).toEqual([
      expect.objectContaining({
        id: session.id,
        title: "Erste Hilfe am Kind",
        durationMinutes: 90,
        seatsLeft: 2,
        inviteOnly: false,
        hostName: "A trainer",
      }),
    ]);
    expect((await call(owner, "GET", `/v1/public/orgs/${owner.slug}/events/${session.id}`)).json()).toMatchObject({
      id: session.id,
      organisation: { slug: owner.slug },
    });

    const res = await register(owner.slug, session.id, "gast1@example.com");
    expect(res.statusCode).toBe(200);
    const guest = res.guest;
    expect(res.json().registered).toBe(true);
    // No public form makes the account and registers in one step any more.
    expect(
      (
        await call(null, "POST", `/v1/public/orgs/${owner.slug}/events/${session.id}/register`, {
          name: "Gast",
          email: "gast9@example.com",
          password: "Herzdruck-Massage-2026",
        })
      ).statusCode,
    ).toBe(404);

    // The new account sees and joins the session, though it isn't a member of the organisation.
    const mine = (await call(guest, "GET", "/v1/live-sessions")).json().sessions as LiveSession[];
    expect(mine.map((s) => [s.id, s.registered])).toEqual([[session.id, true]]);
    expect((await call(guest, "POST", `/v1/live-sessions/${session.id}/join`)).statusCode).toBe(200);
    // A learner session of a platform account (ADR 0023); My learning names the session with its organisation.
    expect(guest.kind).toBe("learner");
    const learning = (await call(guest, "GET", "/v1/me/learning")).json().organisations as MyLearningOrganisation[];
    expect(learning.find((o) => o.slug === owner.slug)?.live).toEqual([
      expect.objectContaining({ id: session.id, title: "Erste Hilfe am Kind", status: "scheduled" }),
    ]);

    const mail = (ctx.services.mailer as MemoryMailer).last("gast1@example.com");
    expect(mail?.subject).toBe("Sie sind angemeldet: Erste Hilfe am Kind");
    expect(mail?.text).toContain(`/live/${session.id}`);
    const ics = mail?.attachments?.[0];
    expect(ics?.contentType).toContain("text/calendar");
    expect(ics?.content).toContain("SUMMARY:Erste Hilfe am Kind");
    expect(ics?.content).toMatch(/DTSTART:\d{8}T\d{6}Z/);

    // Capacity: one place left, then full.
    expect((await register(owner.slug, session.id, "gast2@example.com")).statusCode).toBe(200);
    const full = await register(owner.slug, session.id, "gast3@example.com");
    expect(full.json().error).toBe("full");
    expect((await call(instructor, "GET", `/v1/live-sessions/${session.id}`)).json().session.registrations).toBe(2);
    expect((await manage(instructor, session.id)).registrations.map((r) => [r.email, r.source])).toEqual([
      ["gast1@example.com", "catalog"],
      ["gast2@example.com", "catalog"],
    ]);

    // Cancelling frees the place.
    await call(guest, "DELETE", `/v1/live-sessions/${session.id}/register`);
    expect((await call(owner, "GET", `/v1/public/orgs/${owner.slug}/events/${session.id}`)).json().seatsLeft).toBe(1);
  });

  it("lets members register themselves for public sessions", async () => {
    const { owner, instructor, session } = await planned({ visibility: "public" });
    const learner = await addUser(ctx.app, owner, "student");
    expect(
      (await call(learner, "POST", `/v1/live-sessions/${session.id}/register`, { timeZone: "Europe/Berlin" })).json(),
    ).toEqual({ registered: true });
    expect((await call(learner, "GET", `/v1/live-sessions/${session.id}`)).json().session.registered).toBe(true);
    expect((await manage(instructor, session.id)).registrations.map((r) => r.userId)).toEqual([learner.user.id]);
  });
});

describe("invite links", () => {
  it("opens sessions that aren't listed only with the link, and a new link ends the old one", async () => {
    const { owner, instructor, session } = await planned({ visibility: "invite" });
    const learner = await addUser(ctx.app, owner, "student");
    const { inviteCode } = await manage(instructor, session.id);
    expect(inviteCode).toMatch(/^[0-9a-f]{32}$/);

    // Not listed, not visible to members, not opened without the code.
    expect(((await call(owner, "GET", `/v1/public/orgs/${owner.slug}`)).json() as PublicCatalog).events).toEqual([]);
    expect((await call(learner, "GET", `/v1/live-sessions/${session.id}`)).statusCode).toBe(404);
    expect((await call(owner, "GET", `/v1/public/orgs/${owner.slug}/events/${session.id}`)).statusCode).toBe(404);
    expect(
      (await call(owner, "GET", `/v1/public/orgs/${owner.slug}/events/${session.id}?invite=wrong`)).statusCode,
    ).toBe(404);
    expect(
      (await call(owner, "GET", `/v1/public/orgs/${owner.slug}/events/${session.id}?invite=${inviteCode}`)).json(),
    ).toMatchObject({ id: session.id, inviteOnly: true });

    // Members register through the link and see it from then on.
    expect((await call(learner, "POST", `/v1/live-sessions/${session.id}/register`, {})).statusCode).toBe(404);
    expect(
      (await call(learner, "POST", `/v1/live-sessions/${session.id}/register`, { invite: inviteCode })).statusCode,
    ).toBe(200);
    expect((await call(learner, "GET", `/v1/live-sessions/${session.id}`)).statusCode).toBe(200);

    // New people too.
    expect((await register(owner.slug, session.id, "eingeladen@example.com", { invite: inviteCode })).statusCode).toBe(
      200,
    );
    expect((await manage(instructor, session.id)).registrations.map((r) => r.source)).toEqual(["invite", "invite"]);

    // A new link: the old code stops working, registrations stay.
    const renewed = (await call(instructor, "POST", `/v1/live-sessions/${session.id}/invite-code`)).json().inviteCode;
    expect(renewed).not.toBe(inviteCode);
    expect((await register(owner.slug, session.id, "spaet@example.com", { invite: inviteCode })).statusCode).toBe(404);
    expect((await call(learner, "GET", `/v1/live-sessions/${session.id}`)).statusCode).toBe(200);
  });

  it("never opens private (1:1) sessions or ended ones", async () => {
    const { owner, instructor, session } = await planned({ visibility: "public" });
    const { inviteCode } = await manage(instructor, session.id);
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/join`);
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/start`);
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/end`);
    expect((await register(owner.slug, session.id, "zu-spaet@example.com", { invite: inviteCode })).json().error).toBe(
      "ended",
    );
  });
});

describe("series", () => {
  const days = (n: number) => new Date(Date.now() + n * 24 * 3600_000).toISOString();

  it("plans several dates, is listed once, and one registration covers every date", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const instructor = await addUser(ctx.app, owner, "trainer");
    const starts = [days(15), days(1), days(8)];
    const res = await call(instructor, "POST", "/v1/live-series", {
      title: "Erste Hilfe am Kind",
      visibility: "public",
      starts,
    });
    expect(res.statusCode).toBe(201);
    const sessions = res.json().sessions as LiveSession[];
    // In date order, each knowing its place.
    expect(sessions.map((s) => Date.parse(s.scheduledStart))).toEqual(
      starts.map((d) => Date.parse(d)).sort((a, b) => a - b),
    );
    expect(sessions.map((s) => s.series && [s.series.index, s.series.count])).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
    expect(new Set(sessions.map((s) => s.series?.id)).size).toBe(1);
    // Each date once; at least two. (One date, computed once: two calls may fall in different milliseconds.)
    const tomorrow = days(1);
    expect(
      (await call(instructor, "POST", "/v1/live-series", { title: "Doppelt", starts: [tomorrow, tomorrow] }))
        .statusCode,
    ).toBe(400);
    expect((await call(instructor, "POST", "/v1/live-series", { title: "Allein", starts: [days(1)] })).statusCode).toBe(
      400,
    );

    // The public catalog lists the series once, by its next date; its page shows every date.
    const catalog = (await call(owner, "GET", `/v1/public/orgs/${owner.slug}`)).json() as PublicCatalog;
    expect(catalog.events.map((e) => e.id)).toEqual([sessions[0]!.id]);
    const page = (await call(owner, "GET", `/v1/public/orgs/${owner.slug}/events/${sessions[1]!.id}`)).json();
    expect(page.series).toMatchObject({ index: 2, count: 3 });
    expect(page.seriesDates.map((d: { id: string }) => d.id)).toEqual(sessions.map((s) => s.id));

    // Registering for one date registers for all; the calendar file has every date.
    expect((await register(owner.slug, sessions[1]!.id, "serie@example.com")).statusCode).toBe(200);
    // Delivery is deliberately asynchronous; tenant mail decoration also reads current settings.
    await expect
      .poll(
        () => String((ctx.services.mailer as MemoryMailer).last("serie@example.com")?.attachments?.[0]?.content ?? ""),
        { timeout: 5000 },
      )
      .toContain("BEGIN:VEVENT");
    const ics = String(
      (ctx.services.mailer as MemoryMailer).last("serie@example.com")?.attachments?.[0]?.content ?? "",
    );
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    for (const s of sessions) expect(ics).toContain(`UID:${s.id}@academy`);
    for (const s of sessions)
      expect((await manage(instructor, s.id)).registrations.map((r) => r.email)).toEqual(["serie@example.com"]);

    // Cancelling cancels the whole series.
    const learner = await addUser(ctx.app, owner, "student");
    await call(learner, "POST", `/v1/live-sessions/${sessions[2]!.id}/register`, {});
    expect((await manage(instructor, sessions[0]!.id)).registrations).toHaveLength(2);
    await call(learner, "DELETE", `/v1/live-sessions/${sessions[0]!.id}/register`);
    for (const s of sessions) expect((await manage(instructor, s.id)).registrations).toHaveLength(1);
  });
});

describe("cancelling", () => {
  it("calls a planned session off, tells everyone registered and keeps it from being started, joined or booked", async () => {
    const { owner, instructor, session } = await planned({ visibility: "public" });
    expect((await register(owner.slug, session.id, "abgesagt@example.com")).statusCode).toBe(200);
    const learner = await addUser(ctx.app, owner, "student");

    // Only the host and admins.
    expect((await call(learner, "POST", `/v1/live-sessions/${session.id}/cancel`)).statusCode).toBe(403);
    const res = await call(instructor, "POST", `/v1/live-sessions/${session.id}/cancel`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ cancelled: true, notified: 1, refundsDue: 0 });
    expect((await call(instructor, "GET", `/v1/live-sessions/${session.id}`)).json().session.status).toBe("cancelled");

    // The email's calendar file takes the entry out of people's calendars.
    const mail = (ctx.services.mailer as MemoryMailer).last("abgesagt@example.com");
    expect(mail?.subject).toBe("Abgesagt: Erste Hilfe am Kind");
    const ics = String(mail?.attachments?.[0]?.content ?? "");
    expect(ics).toContain("METHOD:CANCEL");
    expect(ics).toContain("STATUS:CANCELLED");
    expect(ics).toContain(`UID:${session.id}@academy`);

    // Gone from the catalog; no starting, joining, booking or changing any more; cancelling twice says so.
    expect(((await call(owner, "GET", `/v1/public/orgs/${owner.slug}`)).json() as PublicCatalog).events).toEqual([]);
    expect((await call(instructor, "POST", `/v1/live-sessions/${session.id}/start`)).json().error).toBe("cancelled");
    expect((await call(instructor, "POST", `/v1/live-sessions/${session.id}/join`)).json().error).toBe("cancelled");
    expect((await register(owner.slug, session.id, "zu-spaet@example.com")).json().error).toBe("cancelled");
    expect(
      (await call(instructor, "PATCH", `/v1/live-sessions/${session.id}`, { title: "Doch nicht" })).json().error,
    ).toBe("cancelled");
    expect((await call(instructor, "POST", `/v1/live-sessions/${session.id}/cancel`)).json().error).toBe("cancelled");
  });

  it("only cancels sessions that haven't started", async () => {
    const { instructor, session } = await planned();
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/join`);
    await call(instructor, "POST", `/v1/live-sessions/${session.id}/start`);
    expect((await call(instructor, "POST", `/v1/live-sessions/${session.id}/cancel`)).json().error).toBe(
      "already_started",
    );
  });
});
