import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { AuthResponse, LiveSession, LiveResource } from "@academy/contracts";
import {
  addUser,
  bearer,
  catalogLearner,
  createTestApp,
  publishOrganisation,
  setMarketplace,
  signup,
  type TestContext,
} from "./helpers.js";
import { withTenant } from "../src/db/client.js";
import { sweepLiveWaitlists } from "../src/modules/live/waitlist.js";
import { exportUserData, eraseUser } from "../src/compliance/privacy.js";
import { signWebhook } from "../src/payments/stripe.js";
import type { MemoryMailer } from "../src/mail/mailer.js";

let ctx: TestContext,
  checkouts = 0;
const secret = "whsec_logistics_test";
const stripe = createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    if (req.url === "/v1/checkout/sessions") {
      const id = "cs_logistics_" + ++checkouts;
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ id, url: "https://checkout.test/" + id }));
    } else res.writeHead(404).end();
  });
});
beforeAll(async () => {
  await new Promise<void>((r) => stripe.listen(0, "127.0.0.1", r));
  ctx = await createTestApp({
    webUrl: "https://academy.example.test",
    stripe: {
      secretKey: "sk_test_logistics",
      webhookSecret: secret,
      apiUrl: "http://127.0.0.1:" + (stripe.address() as AddressInfo).port,
      automaticTax: false,
      invoices: false,
    },
  });
  // Organisations sell through the platform's account (the double): a marketplace only (ADR 0200).
  await setMarketplace(ctx, { enabled: true, allowOwn: false });
});
afterAll(async () => {
  await setMarketplace(ctx, { enabled: false });
  await ctx.close();
  stripe.close();
});
const call = (
  u: AuthResponse | null,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  payload?: object,
) =>
  // Public signup has an IP limit shared by the test Redis. This suite owns its test IP.
  ctx.app.inject({
    method,
    url,
    ...(!u ? { remoteAddress: "192.0.2.157" } : {}),
    headers: u ? bearer(u.token) : {},
    ...(payload ? { payload } : {}),
  });
const start = (hours = 48) => new Date(Date.now() + hours * 3600000).toISOString();
async function fixture() {
  const owner = await signup(ctx.app),
    trainer = await addUser(ctx.app, owner, "trainer");
  const users = [
    await addUser(ctx.app, owner, "student"),
    await addUser(ctx.app, owner, "student"),
    await addUser(ctx.app, owner, "student"),
  ];
  const [row] = await ctx.services.sql<{ tenantId: string }[]>`select tenant_id from users where id=${owner.user.id}`;
  return { owner, trainer, users, tenantId: row!.tenantId };
}
async function event(u: AuthResponse, extra: object = {}) {
  const r = await call(u, "POST", "/v1/live-sessions", {
    title: "E3 practice",
    scheduledStart: start(),
    durationMinutes: 60,
    capacity: 1,
    waitlistEnabled: true,
    visibility: "public",
    ...extra,
  });
  expect(r.statusCode, r.body).toBe(201);
  return r.json().session as LiveSession;
}
const join = (u: AuthResponse, s: LiveSession) =>
  call(u, "POST", `/v1/live-sessions/${s.id}/waitlist`, { timeZone: "Europe/Berlin" });
const view = (u: AuthResponse, s: LiveSession) => call(u, "GET", `/v1/live-sessions/${s.id}/waitlist`);
const register = (u: AuthResponse, s: LiveSession) => call(u, "POST", `/v1/live-sessions/${s.id}/register`, {});
const sweep = () =>
  sweepLiveWaitlists(ctx.services.sql, ctx.services.mailer, "https://academy.example.test", { error: vi.fn() });
async function resource(u: AuthResponse, extra: object = {}) {
  const r = await call(u, "POST", "/v1/live-resources", { kind: "room", name: "Room One", capacity: 10, ...extra });
  expect(r.statusCode, r.body).toBe(201);
  return r.json().resource as LiveResource;
}
async function webhook(type: string, id: string, payment_status?: string) {
  const payload = JSON.stringify({ id: "evt_" + crypto.randomUUID(), type, data: { object: { id, payment_status } } });
  return ctx.app.inject({
    method: "POST",
    url: "/v1/payments/stripe/webhook",
    headers: { "content-type": "application/json", "stripe-signature": signWebhook(payload, secret) },
    payload,
  });
}

describe("waitlists", () => {
  it("preserves FIFO, idempotence and rejoin order, and grants no room access before promotion", async () => {
    const {
        owner,
        trainer,
        users: [a, b, c],
      } = await fixture(),
      s = await event(trainer);
    expect((await register(a!, s)).statusCode).toBe(200);
    expect((await join(b!, s)).json().entry).toMatchObject({ state: "waiting", position: 1 });
    expect((await join(c!, s)).json().entry.position).toBe(2);
    expect((await join(b!, s)).json().entry.position).toBe(1);
    expect((await call(b!, "POST", `/v1/live-sessions/${s.id}/join`)).json().error).toBe("registration_required");
    expect((await call(b!, "GET", `/v1/live-sessions/${s.id}/waitlist/manage`)).statusCode).toBe(403);
    await call(b!, "DELETE", `/v1/live-sessions/${s.id}/waitlist`);
    expect((await join(b!, s)).json().entry.position).toBe(2);
    await call(a!, "DELETE", `/v1/live-sessions/${s.id}/register`);
    expect((await view(c!, s)).json()).toMatchObject({ registered: true, entry: { state: "promoted" } });
    expect((await view(b!, s)).json().entry).toMatchObject({ state: "waiting", position: 1 });
    const management = await call(owner, "GET", `/v1/live-sessions/${s.id}/waitlist/manage`);
    expect(management.json().entries.map((w: { userId: string }) => w.userId)).toEqual([b!.user.id]);
    await call(trainer, "PATCH", `/v1/live-sessions/${s.id}`, { capacity: 2 });
    expect((await view(b!, s)).json().registered).toBe(true);
  });

  it("serializes simultaneous joins, direct registrations and cancellation without overbooking", async () => {
    const {
        trainer,
        users: [a, b, c],
      } = await fixture(),
      s = await event(trainer);
    const replies = await Promise.all([register(a!, s), register(b!, s)]);
    expect(replies.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const winner = replies[0]!.statusCode === 200 ? a! : b!,
      loser = winner === a ? b! : a!;
    await join(loser, s);
    await join(c!, s);
    await Promise.all([call(winner, "DELETE", `/v1/live-sessions/${s.id}/register`), register(c!, s)]);
    expect((await view(loser, s)).json().registered).toBe(true);
    const [count] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from live_registrations where session_id=${s.id} and status='active'`;
    expect(count!.n).toBe(1);
  });

  it("promotes entire remaining series atomically and cancels queues on closure", async () => {
    const {
      owner,
      users: [a, b],
    } = await fixture();
    const response = await call(owner, "POST", "/v1/live-series", {
      title: "E3 series",
      starts: [start(48), start(72)],
      capacity: 1,
      waitlistEnabled: true,
      visibility: "public",
    });
    expect(response.statusCode, response.body).toBe(201);
    const [first, second] = response.json().sessions as LiveSession[];
    await register(a!, first!);
    await join(b!, second!);
    await call(owner, "PATCH", `/v1/live-sessions/${first!.id}`, { capacity: 2 });
    expect((await view(b!, first!)).json().registered).toBe(false);
    await call(a!, "DELETE", `/v1/live-sessions/${first!.id}/register`);
    expect((await view(b!, first!)).json().registered).toBe(true);
    expect((await view(b!, second!)).json().registered).toBe(true);
    await call(owner, "PATCH", `/v1/live-sessions/${first!.id}`, { capacity: 1 });
    await join(a!, first!);
    await call(owner, "POST", `/v1/live-sessions/${first!.id}/cancel`);
    expect((await view(a!, second!)).json().entry.state).toBe("waiting");
    await call(owner, "POST", `/v1/live-sessions/${second!.id}/cancel`);
    expect((await view(a!, second!)).json().entry.state).toBe("cancelled");
  });

  it("reserves paid offers without charging, expires offers and keeps in-flight payments until provider settlement", async () => {
    const {
        owner,
        users: [a, b, c],
      } = await fixture(),
      s = await event(owner, { priceCents: 500 });
    const before = checkouts;
    expect((await join(a!, s)).json().entry.state).toBe("offered");
    expect(checkouts).toBe(before);
    expect((await join(b!, s)).json().entry.state).toBe("waiting");
    const paid = await call(a!, "POST", `/v1/live-sessions/${s.id}/checkout`, { waiver: true });
    expect(paid.statusCode, paid.body).toBe(200);
    expect((await call(owner, "PATCH", `/v1/live-sessions/${s.id}`, { waitlistEnabled: false })).json().error).toBe(
      "waitlist_pending_payments",
    );
    expect((await call(a!, "POST", `/v1/live-sessions/${s.id}/checkout`, { waiver: true })).json().error).toBe(
      "checkout_pending",
    );
    const checkoutId = paid.json().checkoutUrl.split("/").pop();
    await ctx.services
      .sql`update live_waitlist set offered_until=now()-interval '1 minute' where user_id=${a!.user.id}`;
    await ctx.services.sql`update orders set created_at=now()-interval '2 hours' where user_id=${a!.user.id}`;
    await sweep();
    expect((await view(a!, s)).json().entry.state).toBe("expired");
    expect((await view(b!, s)).json().entry.state).toBe("waiting");
    expect((await call(c!, "POST", `/v1/live-sessions/${s.id}/checkout`, { waiver: true })).json().error).toBe("full");
    expect((await webhook("checkout.session.completed", checkoutId, "paid")).statusCode).toBe(200);
    expect((await view(a!, s)).json().registered).toBe(true);
    await call(a!, "DELETE", `/v1/live-sessions/${s.id}/register`);
    expect((await view(b!, s)).json().entry.state).toBe("offered");
    await join(c!, s);
    await ctx.services
      .sql`update live_waitlist set offered_until=now()-interval '1 minute' where user_id=${b!.user.id}`;
    await sweep();
    expect((await view(c!, s)).json().entry.state).toBe("offered");
  });

  it("uses atomic payment reservations across a series and releases terminal failed payments", async () => {
    const {
      owner,
      users: [a, b],
    } = await fixture();
    const res = await call(owner, "POST", "/v1/live-series", {
      title: "Paid series",
      starts: [start(48), start(72)],
      capacity: 1,
      priceCents: 900,
      waitlistEnabled: true,
      visibility: "public",
    });
    expect(res.statusCode, res.body).toBe(201);
    const [first, second] = res.json().sessions as LiveSession[];
    const attempts = await Promise.all([
      call(a!, "POST", `/v1/live-sessions/${first!.id}/checkout`, { waiver: true }),
      call(b!, "POST", `/v1/live-sessions/${second!.id}/checkout`, { waiver: true }),
    ]);
    expect(attempts.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const winner = attempts[0]!.statusCode === 200 ? a! : b!,
      loser = winner === a ? b! : a!;
    const id = attempts
      .find((r) => r.statusCode === 200)!
      .json()
      .checkoutUrl.split("/")
      .pop();
    await join(loser, first!);
    await webhook("checkout.session.expired", id);
    expect((await view(loser, first!)).json().entry.state).toBe("offered");
  });

  it("honours late successful payments through the queue without overbooking or charging twice", async () => {
    const {
        owner,
        users: [a, b],
      } = await fixture(),
      s = await event(owner, { priceCents: 800 });
    const aOrder = await call(a!, "POST", `/v1/live-sessions/${s.id}/checkout`, { waiver: true });
    expect(aOrder.statusCode, aOrder.body).toBe(200);
    const aId = aOrder.json().checkoutUrl.split("/").pop();
    await webhook("checkout.session.expired", aId);
    const bOrder = await call(b!, "POST", `/v1/live-sessions/${s.id}/checkout`, { waiver: true });
    expect(bOrder.statusCode, bOrder.body).toBe(200);
    await webhook("checkout.session.completed", bOrder.json().checkoutUrl.split("/").pop(), "paid");
    expect((await webhook("checkout.session.completed", aId, "paid")).statusCode).toBe(200);
    expect((await view(a!, s)).json()).toMatchObject({ registered: false, entry: { state: "waiting" } });
    const before = checkouts;
    await call(b!, "DELETE", `/v1/live-sessions/${s.id}/register`);
    expect((await view(a!, s)).json()).toMatchObject({ registered: true, entry: { state: "promoted" } });
    expect(checkouts).toBe(before);
    const rows = await ctx.services.sql<
      { source: string }[]
    >`select source from live_registrations where session_id=${s.id} and status='active'`;
    expect(rows.map((r) => r.source)).toEqual(["purchase"]);
  });

  it("lets learners from the catalog join full queues and isolates tenant, current roles and erased people", async () => {
    const {
        owner,
        trainer,
        users: [a, b],
        tenantId,
      } = await fixture(),
      s = await event(trainer);
    await publishOrganisation(ctx.app, owner);
    await register(a!, s);
    // Signed in with a platform account and joined as a customer (ADR 0282), then into the full queue.
    const guest = await catalogLearner(ctx, owner.slug, {
      name: "Queue guest",
      email: "queue-" + s.id + "@example.test",
    });
    const queued = await join(guest, s);
    expect(queued.statusCode, queued.body).toBe(200);
    expect(queued.json()).toMatchObject({ registered: false, entry: { state: "waiting" } });
    const foreign = await signup(ctx.app);
    expect((await call(foreign, "GET", `/v1/live-sessions/${s.id}/waitlist`)).statusCode).toBe(404);
    await join(b!, s);
    await ctx.services.sql`update users set suspended_at=now() where id=${b!.user.id}`;
    expect((await join(b!, s)).statusCode).toBe(401); // a suspended person's session ends at once (ADR 0431)
    const exported = await withTenant(ctx.services.sql, { tenantId, userId: guest.user.id }, (tx) =>
      exportUserData(tx, tenantId, guest.user.id, ctx.services.keyring),
    );
    expect((exported.live as { waitlist: unknown[] }).waitlist).toHaveLength(1);
    await withTenant(ctx.services.sql, { tenantId, system: true }, (tx) => eraseUser(tx, guest.user.id));
    expect(await ctx.services.sql`select 1 from live_waitlist where user_id=${guest.user.id}`).toHaveLength(0);
    await call(a!, "DELETE", `/v1/live-sessions/${s.id}/register`);
    expect((await call(trainer, "GET", `/v1/live-sessions/${s.id}/waitlist/manage`)).json().entries).toHaveLength(0);
    await ctx.services.sql`update users set roles='{student}' where id=${trainer.user.id}`;
    expect((await call(trainer, "GET", "/v1/live-resources")).statusCode).toBe(403);
  });

  it("retries queued mail, suppresses stale notices and sends one calendar confirmation", async () => {
    const {
        trainer,
        users: [a, b],
      } = await fixture(),
      s = await event(trainer);
    await register(a!, s);
    await join(b!, s);
    const fail = vi.fn(async () => {
      throw new Error("temporary delivery failure");
    });
    await sweepLiveWaitlists(ctx.services.sql, { send: fail }, "https://academy.example.test", { error: vi.fn() });
    const [message] = await ctx.services.sql<
      { attempts: number }[]
    >`select m.attempts from live_waitlist_mail m join live_waitlist w on w.id=m.entry_id where w.user_id=${b!.user.id} and m.sent_at is null`;
    expect(message!.attempts).toBe(1);
    await call(a!, "DELETE", `/v1/live-sessions/${s.id}/register`);
    await ctx.services
      .sql`update live_waitlist_mail set retry_at=now() where entry_id in (select id from live_waitlist where user_id=${b!.user.id})`;
    const mailer = ctx.services.mailer as MemoryMailer;
    await sweep();
    await sweep();
    const confirmations = mailer.sent.filter(
      (m) => m.to === b!.user.email && m.attachments?.some((a) => a.contentType.includes("text/calendar")),
    );
    expect(confirmations).toHaveLength(1);
    const cancelled = await event(trainer, { scheduledStart: start(96) });
    await join(b!, cancelled);
    await call(trainer, "POST", `/v1/live-sessions/${cancelled.id}/cancel`);
    await sweep();
    expect(
      mailer.sent.filter(
        (m) =>
          m.to === b!.user.email &&
          m.attachments?.some(
            (a) => a.contentType.includes("method=PUBLISH") && String(a.content).includes(cancelled.id),
          ),
      ),
    ).toHaveLength(0);
  });
});

describe("resource planning", () => {
  it("enforces exclusive room bookings under concurrency, allows adjacency and releases cancellation", async () => {
    const { owner, trainer } = await fixture(),
      r = await resource(owner);
    const when = start();
    const payload = {
      title: "Reserved room",
      scheduledStart: when,
      durationMinutes: 60,
      capacity: 10,
      resourceIds: [r.id],
    };
    const attempts = await Promise.all([
      call(owner, "POST", "/v1/live-sessions", payload),
      call(trainer, "POST", "/v1/live-sessions", payload),
    ]);
    expect(attempts.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    const first = attempts.find((r) => r.statusCode === 201)!.json().session as LiveSession;
    const adjacent = await event(trainer, {
      scheduledStart: new Date(Date.parse(when) + 3600000).toISOString(),
      capacity: 10,
      resourceIds: [r.id],
    });
    expect(
      (await call(owner, "PATCH", `/v1/live-sessions/${adjacent.id}`, { scheduledStart: when })).json().error,
    ).toBe("resource_conflict");
    expect((await call(owner, "PUT", `/v1/live-resources/${r.id}`, { ...r, active: false })).json().error).toBe(
      "resource_in_use",
    );
    await call(owner, "POST", `/v1/live-sessions/${first.id}/cancel`);
    expect((await call(owner, "PATCH", `/v1/live-sessions/${adjacent.id}`, { scheduledStart: when })).statusCode).toBe(
      200,
    );
    const calendar = await call(
      trainer,
      "GET",
      `/v1/live-resources/calendar?from=${encodeURIComponent(start(47))}&to=${encodeURIComponent(start(52))}`,
    );
    expect(calendar.json().bookings.map((b: { sessionId: string }) => b.sessionId)).toEqual([adjacent.id]);
    await call(trainer, "POST", `/v1/live-sessions/${adjacent.id}/join`);
    expect((await call(trainer, "POST", `/v1/live-sessions/${adjacent.id}/start`)).statusCode).toBe(200);
    const edit = await call(trainer, "PATCH", `/v1/live-sessions/${adjacent.id}`, {
      title: "Updated during event",
      resourceIds: [r.id],
      scheduledStart: when,
    });
    expect(edit.statusCode, edit.body).toBe(200);
    expect((await call(trainer, "PATCH", `/v1/live-sessions/${adjacent.id}`, { resourceIds: [] })).json().error).toBe(
      "resource_started",
    );
    expect(
      (await call(trainer, "PATCH", `/v1/live-sessions/${adjacent.id}`, { scheduledStart: start(96) })).json().error,
    ).toBe("resource_started");
  });

  it("checks capacity, co-presenter collisions, atomic series rollback and cross-tenant IDs", async () => {
    const {
        owner,
        trainer,
        users: [student],
        tenantId,
      } = await fixture(),
      r = await resource(owner),
      equipment = await resource(owner, { name: "Projector", kind: "equipment", capacity: null });
    const admin = await addUser(ctx.app, owner, "org_admin");
    expect((await call(admin, "GET", "/v1/live-resources")).statusCode).toBe(200);
    for (const actor of [admin, trainer, student!]) {
      const created = await call(actor, "POST", "/v1/me/tokens", { name: "E3 test" });
      expect(created.statusCode, created.body).toBe(201);
      const rpc = await ctx.app.inject({
        method: "POST",
        url: "/v1/mcp",
        headers: bearer(created.json().secret),
        payload: { jsonrpc: "2.0", id: 1, method: "tools/list" },
      });
      const names = rpc.json().result.tools.map((tool: { name: string }) => tool.name) as string[];
      expect(names.includes("list_live_resources")).toBe(actor !== student);
      expect(names.includes("create_live_resource")).toBe(actor === admin);
    }
    expect(
      (
        await call(
          admin,
          "GET",
          `/v1/live-resources/calendar?from=${encodeURIComponent(start(47))}&to=${encodeURIComponent(start(52))}`,
        )
      ).statusCode,
    ).toBe(200);
    expect((await call(trainer, "POST", "/v1/live-resources", { kind: "room", name: "No rights" })).statusCode).toBe(
      403,
    );
    expect((await call(student!, "GET", "/v1/live-resources")).statusCode).toBe(403);
    expect(
      (
        await call(owner, "POST", "/v1/live-sessions", {
          title: "Too many",
          scheduledStart: start(),
          capacity: 11,
          resourceIds: [r.id],
        })
      ).json().error,
    ).toBe("resource_capacity");
    const when = start(),
      s = await event(owner, {
        scheduledStart: when,
        capacity: 10,
        resourceIds: [r.id],
        presenterIds: [trainer.user.id],
      });
    expect(
      (
        await call(trainer, "POST", "/v1/live-sessions", {
          title: "Trainer conflict",
          scheduledStart: when,
          resourceIds: [equipment.id],
        })
      ).json().error,
    ).toBe("resource_trainer_busy");
    const series = await call(trainer, "POST", "/v1/live-series", {
      title: "Rollback series",
      starts: [start(96), when],
      capacity: 10,
      resourceIds: [r.id],
    });
    expect(series.statusCode).toBe(409);
    expect(
      await ctx.services.sql`select 1 from live_sessions where tenant_id=${tenantId} and title='Rollback series'`,
    ).toHaveLength(0);
    expect((await call(owner, "PUT", `/v1/live-resources/${r.id}`, { ...r, capacity: 9 })).json().error).toBe(
      "resource_in_use",
    );
    const foreign = await signup(ctx.app);
    expect(
      (
        await call(foreign, "POST", "/v1/live-sessions", {
          title: "Foreign resource",
          scheduledStart: start(),
          capacity: 10,
          resourceIds: [r.id],
        })
      ).json().error,
    ).toBe("resource_unavailable");
    expect((await call(foreign, "GET", "/v1/live-resources")).json().resources).toHaveLength(0);
    expect((await call(owner, "PATCH", `/v1/live-sessions/${s.id}`, { capacity: null })).json().error).toBe(
      "resource_capacity",
    );
  });
});
