import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { readMaintenance } from "../src/ops/maintenance.js";

/*
 * Maintenance windows (ADR 0284). Only this file's app follows maintenance_windows (MAINTENANCE_GUARD
 * is off in tests, which share one database), so a window locked here locks no other test.
 */
let ctx: TestContext;
const min = 60_000;
const at = (offset: number) => new Date(Date.now() + offset);

async function windowRow(fields: {
  startsAt: Date;
  plannedEndAt?: Date;
  announced?: boolean;
  lockedAt?: Date | null;
  testingSince?: Date | null;
  testAccounts?: string[];
  note?: Record<string, string>;
}) {
  const [w] = await ctx.services.sql<{ id: string }[]>`
    insert into maintenance_windows (starts_at, planned_end_at, reason, public_note, announced_at, locked_at, testing_since, test_accounts, created_by)
    values (${fields.startsAt}, ${fields.plannedEndAt ?? new Date(fields.startsAt.getTime() + 90 * min)}, 'test', ${ctx.services.sql.json(fields.note ?? {})},
      ${fields.announced === false ? null : new Date()}, ${fields.lockedAt ?? null}, ${fields.testingSince ?? null}, ${fields.testAccounts ?? []}::uuid[], 'ops@example.test')
    returning id`;
  ctx.services.maintenance.forget();
  return w!.id;
}

const end = async (id: string) => {
  await ctx.services
    .sql`update maintenance_windows set ended_at = now(), ended_by = 'ops@example.test' where id = ${id}`;
  ctx.services.maintenance.forget();
};

/** Windows not begun are cancelled, the others end. */
async function closeAll() {
  await ctx.services.sql`update maintenance_windows set cancelled_at = now(), cancelled_by = 'test'
    where ended_at is null and cancelled_at is null and created_by = 'ops@example.test' and locked_at is null and (announced_at is null or starts_at > now())`;
  await ctx.services
    .sql`update maintenance_windows set ended_at = now(), ended_by = 'test' where ended_at is null and cancelled_at is null and created_by = 'ops@example.test'`;
}

beforeAll(async () => {
  ctx = await createTestApp({ maintenance: { guard: true } });
});
afterAll(async () => {
  await closeAll();
  await ctx.close();
});
beforeEach(async () => {
  // Every test starts without an open window of this file's.
  await closeAll();
  ctx.services.maintenance.forget();
});

const state = async () =>
  (await ctx.app.inject({ method: "GET", url: "/v1/public/maintenance" })).json() as {
    phase: string;
    window: { overrun: boolean; note: Record<string, string>; lockedSince: string | null } | null;
  };

describe("maintenance windows", () => {
  it("shows an announced window to everyone and keeps the portal open", async () => {
    const owner = await signup(ctx.app);
    await windowRow({
      startsAt: at(3 * 24 * 60 * min),
      note: { de: "Großes Update", en: "Big update", xx1: "dropped" },
    });
    const s = await state();
    expect(s.phase).toBe("announced");
    expect(s.window?.note).toEqual({ de: "Großes Update", en: "Big update" });
    expect(s.window?.lockedSince).toBeNull();
    expect((await ctx.app.inject({ method: "GET", url: "/v1/me", headers: bearer(owner.token) })).statusCode).toBe(200);
  });

  it("warns in the last hour, and a draft or a cancelled window shows nothing", async () => {
    const draft = await windowRow({ startsAt: at(-10 * min), announced: false });
    expect((await state()).phase).toBe("none");
    await ctx.services.sql`update maintenance_windows set cancelled_at = now(), cancelled_by = 'x' where id = ${draft}`;
    const id = await windowRow({ startsAt: at(30 * min) });
    expect((await state()).phase).toBe("warning");
    await ctx.services.sql`update maintenance_windows set cancelled_at = now(), cancelled_by = 'x' where id = ${id}`;
    ctx.services.maintenance.forget();
    expect((await state()).phase).toBe("none");
  });

  it("starts nothing long in the last half hour: lab sessions and live media wait until afterwards", async () => {
    const owner = await signup(ctx.app);
    await windowRow({ startsAt: at(20 * min) });
    const lab = await ctx.app.inject({
      method: "POST",
      url: "/v1/lab-projects/00000000-0000-4000-8000-000000000000/session",
      headers: bearer(owner.token),
      payload: {},
    });
    expect(lab.statusCode).toBe(503);
    expect(lab.json().error).toBe("maintenance_soon");
    expect(await ctx.services.maintenance.holdNewWork()).toBe(true);
    // An hour before: warned, but not held yet.
    await closeAll();
    await windowRow({ startsAt: at(50 * min) });
    expect((await state()).phase).toBe("warning");
    expect(await ctx.services.maintenance.holdNewWork()).toBe(false);
  });

  it("locks by itself at the start: 503 everywhere, no sign-in, health and state still answer", async () => {
    const owner = await signup(ctx.app);
    const id = await windowRow({ startsAt: at(-1 * min) });
    expect((await state()).phase).toBe("locked");
    const me = await ctx.app.inject({ method: "GET", url: "/v1/me", headers: bearer(owner.token) });
    expect(me.statusCode).toBe(503);
    expect(me.json()).toMatchObject({ error: "maintenance", maintenance: { phase: "locked" } });
    expect(Number(me.headers["retry-after"])).toBeGreaterThanOrEqual(60);
    const login = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/dev-login",
      payload: { tenantSlug: owner.slug, email: `owner@${owner.slug}.test` },
    });
    expect(login.statusCode).toBe(503);
    // Payments that came in now would be lost by a restore: the providers send them again later.
    expect((await ctx.app.inject({ method: "POST", url: "/v1/payments/adyen/webhook", payload: {} })).statusCode).toBe(
      503,
    );
    expect((await ctx.app.inject({ method: "GET", url: "/healthz" })).statusCode).toBe(200);
    // The web app's frame reads the portal's context and the operator's details to show the maintenance page.
    expect((await ctx.app.inject({ method: "GET", url: "/v1/portal/context?host=localhost" })).statusCode).not.toBe(
      503,
    );
    expect((await ctx.app.inject({ method: "GET", url: "/v1/public/docs" })).statusCode).not.toBe(503); // signed in (ADR 0337), never locked
    await end(id);
  });

  it("locks at once by hand, also without an announcement, and never ends by itself", async () => {
    const id = await windowRow({
      startsAt: at(-130 * min),
      announced: false,
      lockedAt: at(-120 * min),
      plannedEndAt: at(-1 * min),
    });
    const s = await state();
    expect(s.phase).toBe("locked");
    expect(s.window?.overrun).toBe(true);
    await end(id);
    expect((await state()).phase).toBe("none");
  });

  it("ends every session from before the lock; afterwards people sign in anew", async () => {
    const owner = await signup(ctx.app);
    // Tokens count in whole seconds: the lock begins a second after the session.
    await new Promise((r) => setTimeout(r, 1100));
    const id = await windowRow({ startsAt: at(0) });
    await end(id);
    const old = await ctx.app.inject({ method: "GET", url: "/v1/me", headers: bearer(owner.token) });
    expect(old.statusCode).toBe(401);
    await new Promise((r) => setTimeout(r, 1100));
    const login = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/dev-login",
      payload: { tenantSlug: owner.slug, email: `owner@${owner.slug}.test` },
    });
    expect(login.statusCode).toBe(200);
    const fresh = await ctx.app.inject({ method: "GET", url: "/v1/me", headers: bearer(login.json().token) });
    expect(fresh.statusCode).toBe(200);
  });

  it("lets only the window's test accounts sign in while testing", async () => {
    const tester = await signup(ctx.app);
    const other = await signup(ctx.app);
    const [acc] = await ctx.services.sql<
      { accountId: string }[]
    >`select account_id from users where id = ${tester.user.id}`;
    await new Promise((r) => setTimeout(r, 1100));
    const id = await windowRow({ startsAt: at(0), testingSince: at(0), testAccounts: [acc!.accountId] });
    expect((await state()).phase).toBe("testing");
    // Their session from before the lock is over too.
    expect((await ctx.app.inject({ method: "GET", url: "/v1/me", headers: bearer(tester.token) })).statusCode).toBe(
      503,
    );
    const refused = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/dev-login",
      payload: { tenantSlug: other.slug, email: `owner@${other.slug}.test` },
    });
    expect(refused.statusCode).toBe(503);
    expect(refused.json().error).toBe("maintenance");
    const login = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/dev-login",
      payload: { tenantSlug: tester.slug, email: `owner@${tester.slug}.test` },
    });
    expect(login.statusCode).toBe(200);
    expect(
      (await ctx.app.inject({ method: "GET", url: "/v1/me", headers: bearer(login.json().token) })).statusCode,
    ).toBe(200);
    await end(id);
  });

  it("reads nothing when the guard is off (the other tests)", async () => {
    const id = await windowRow({ startsAt: at(-1 * min) });
    const off = await createTestApp();
    try {
      const owner = await signup(off.app);
      expect((await off.app.inject({ method: "GET", url: "/v1/me", headers: bearer(owner.token) })).statusCode).toBe(
        200,
      );
      expect((await off.app.inject({ method: "GET", url: "/v1/public/maintenance" })).json()).toEqual({
        phase: "none",
        window: null,
      });
    } finally {
      await off.close();
      await end(id);
    }
  });

  it("puts the lock under way before the next announced window", async () => {
    await windowRow({ startsAt: at(5 * 24 * 60 * min) });
    const id = await windowRow({ startsAt: at(-2 * min) });
    const s = await readMaintenance(ctx.services.sql);
    expect(s.phase).toBe("locked");
    expect(s.window?.id).toBe(id);
    expect(s.lastLockStart).toBeGreaterThan(0);
    await end(id);
  });
});
