import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/** Administrators suspend people in the person dialog and let them in again. */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const suspend = (token: string, id: string, suspended: boolean, reason?: string) =>
  ctx.app.inject({
    method: "PUT",
    url: `/v1/admin/users/${id}/suspension`,
    headers: bearer(token),
    payload: { suspended, ...(reason ? { reason } : {}) },
  });

describe("suspending a person", () => {
  it("ends their sessions until an administrator lets them in again", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    expect((await ctx.app.inject({ method: "GET", url: "/v1/me", headers: bearer(student.token) })).statusCode).toBe(
      200,
    );

    // Sessions count in whole seconds: the one from before is a second older than the reactivation below.
    await new Promise((r) => setTimeout(r, 1100));
    const done = await suspend(owner.token, student.user.id, true, "Investigation of a complaint");
    expect(done.statusCode, done.body).toBe(200);
    expect(done.json()).toEqual({ ok: true, changed: true });
    expect((await ctx.app.inject({ method: "GET", url: "/v1/me", headers: bearer(student.token) })).statusCode).toBe(
      401,
    );
    const people = (await ctx.app.inject({ method: "GET", url: "/v1/users", headers: bearer(owner.token) })).json()
      .users as { id: string; status: string }[];
    expect(people.find((p) => p.id === student.user.id)!.status).toBe("suspended");
    const [log] = await ctx.services.sql<{ details: Record<string, unknown> }[]>`
      select details from audit_log where tenant_id = ${owner.user.tenantId} and action = 'user.suspended' and target = ${`user:${student.user.id}`}`;
    expect(log!.details).toMatchObject({ via: "admin", reason: "Investigation of a complaint" });
    // Twice changes nothing.
    expect((await suspend(owner.token, student.user.id, true)).json()).toEqual({ ok: true, changed: false });

    expect((await suspend(owner.token, student.user.id, false)).json()).toEqual({ ok: true, changed: true });
    const [row] = await ctx.services.sql<
      { suspendedAt: Date | null }[]
    >`select suspended_at from users where id = ${student.user.id}`;
    expect(row!.suspendedAt).toBeNull();
    // The session from before the suspension stays over; a new sign-in works.
    expect((await ctx.app.inject({ method: "GET", url: "/v1/me", headers: bearer(student.token) })).statusCode).toBe(
      401,
    );
  });

  it("ends sessions from the database too, when the mark in Redis is gone", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const me = () => ctx.app.inject({ method: "GET", url: "/v1/me", headers: bearer(student.token) });
    expect((await me()).statusCode).toBe(200);
    await ctx.services.sql`update users set suspended_at = now() where id = ${student.user.id}`;
    expect((await me()).statusCode).toBe(401);
    await ctx.services.sql`update users set suspended_at = null where id = ${student.user.id}`;
    await ctx.services
      .sql`update accounts set deletion_requested_at = now() where id = (select account_id from users where id = ${student.user.id})`;
    expect((await me()).statusCode).toBe(401);
    await ctx.services
      .sql`update accounts set deletion_requested_at = null where id = (select account_id from users where id = ${student.user.id})`;
    expect((await me()).statusCode).toBe(200);
  });

  it("is for administrators, not for oneself, not for those with more rights", async () => {
    const owner = await signup(ctx.app);
    const admin = await addUser(ctx.app, owner, "org_admin");
    const trainer = await addUser(ctx.app, owner, "trainer");
    expect((await suspend(trainer.token, admin.user.id, true)).statusCode).toBe(403);
    expect((await suspend(owner.token, owner.user.id, true)).json().error).toBe("suspend_self");
    // An organisation administrator can't suspend a global administrator.
    expect((await suspend(admin.token, owner.user.id, true)).statusCode).toBe(403);
    expect((await suspend(owner.token, "00000000-0000-4000-8000-000000000000", true)).statusCode).toBe(404);
  });

  // From the route to the socket.
  describe("and their live connections", () => {
    let address = "";
    const url = async () =>
      (address ||= (
        await ctx.app
          .listen({ host: "127.0.0.1", port: 0 })
          .catch(() => `http://127.0.0.1:${(ctx.app.server.address() as { port: number }).port}`)
      ).replace("http", "ws"));
    /** A realtime socket that authenticated: resolves "ready" or the close code, and closes on request. */
    async function open(token: string) {
      const ws = new WebSocket(`${await url()}/v1/realtime`);
      const closed = new Promise<number>((resolve) => ws.once("close", (code) => resolve(code)));
      const ready = new Promise<string | number>((resolve) => {
        ws.on("open", () => ws.send(JSON.stringify({ op: "auth", token })));
        ws.on("message", (data) => (JSON.parse(String(data)) as { op?: string }).op === "ready" && resolve("ready"));
        void closed.then(resolve);
      });
      return { ws, ready, closed };
    }
    const within = <T>(p: Promise<T>, ms: number) =>
      Promise.race([p, new Promise<"still open">((r) => setTimeout(() => r("still open"), ms))]);
    const signIn = async (owner: { slug: string }, email: string) =>
      (
        await ctx.app.inject({ method: "POST", url: "/v1/auth/dev-login", payload: { tenantSlug: owner.slug, email } })
      ).json() as AuthResponse;

    it("closes the suspended person's open socket at once, not someone else's", async () => {
      const owner = await signup(ctx.app);
      const student = await addUser(ctx.app, owner, "student");
      const other = await addUser(ctx.app, owner, "student");
      const theirs = await open(student.token);
      const others = await open(other.token);
      try {
        expect(await theirs.ready).toBe("ready");
        expect(await others.ready).toBe("ready");
        expect((await suspend(owner.token, student.user.id, true)).statusCode).toBe(200);
        // Well before the minute of the regular check (SESSION_RECHECK_MS): the announcement over Redis closes it.
        expect(await within(theirs.closed, 1500)).toBe(4401);
        expect(others.ws.readyState).toBe(WebSocket.OPEN);
        const again = await open(student.token);
        expect(await within(again.ready, 3000)).toBe(4401);
      } finally {
        theirs.ws.close();
        others.ws.close();
      }
    });

    it("lets them in again with a new sign-in only: the old session stays over, for sockets too", async () => {
      const owner = await signup(ctx.app);
      const student = await addUser(ctx.app, owner, "student");
      // Sessions count in whole seconds: the old one is a second older than the reactivation.
      await new Promise((r) => setTimeout(r, 1100));
      expect((await suspend(owner.token, student.user.id, true)).statusCode).toBe(200);
      expect((await suspend(owner.token, student.user.id, false)).statusCode).toBe(200);
      const old = await open(student.token);
      expect(await within(old.ready, 3000)).toBe(4401);
      expect((await ctx.app.inject({ method: "GET", url: "/v1/me", headers: bearer(student.token) })).statusCode).toBe(
        401,
      );
      const fresh = await signIn(owner, student.user.email);
      expect((await ctx.app.inject({ method: "GET", url: "/v1/me", headers: bearer(fresh.token) })).statusCode).toBe(
        200,
      );
      const now = await open(fresh.token);
      try {
        expect(await within(now.ready, 3000)).toBe("ready");
      } finally {
        now.ws.close();
      }
    });
  });
});
