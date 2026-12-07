import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, LiveSession, PublicCatalog } from "@academy/contracts";
import { withTenant, type Tx } from "../src/db/client.js";
import { publicAvailabilities, publicEvents } from "../src/modules/live/repo.js";
import { addUser, bearer, createTestApp, publishOrganisation, signup, type TestContext } from "./helpers.js";

/** The catalog's free places: read for all its sessions at once, not with a query per date. */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const call = async (user: AuthResponse, method: "GET" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(user.token), ...(payload ? { payload } : {}) });
const days = (n: number) => new Date(Date.now() + n * 24 * 3600_000).toISOString();

/** Counts the statements and fragments built with the transaction (fragments built per date count too). */
function counting(tx: Tx): { tx: Tx; calls: () => number } {
  let n = 0;
  const proxy = new Proxy(tx, {
    apply: (target, self, args) => (n++, Reflect.apply(target as unknown as (...a: unknown[]) => unknown, self, args)),
  });
  return { tx: proxy, calls: () => n };
}

describe("free places in the catalog", () => {
  it("are those of each session's page, and take as many queries for five sessions as for two", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const learner = await addUser(ctx.app, owner, "student");
    const single = (
      await call(trainer, "POST", "/v1/live-sessions", {
        title: "Einzeln",
        visibility: "public",
        capacity: 2,
        scheduledStart: days(2),
      })
    ).json().session as LiveSession;
    const series = (
      await call(trainer, "POST", "/v1/live-series", {
        title: "Reihe",
        visibility: "public",
        capacity: 3,
        starts: [days(1), days(8)],
      })
    ).json().sessions as LiveSession[];
    const open = (
      await call(trainer, "POST", "/v1/live-sessions", {
        title: "Ohne Grenze",
        visibility: "public",
        scheduledStart: days(3),
      })
    ).json().session as LiveSession;
    expect((await call(learner, "POST", `/v1/live-sessions/${single.id}/register`, {})).statusCode).toBe(200);
    expect((await call(learner, "POST", `/v1/live-sessions/${series[1]!.id}/register`, {})).statusCode).toBe(200);

    const catalog = (await call(owner, "GET", `/v1/public/orgs/${owner.slug}`)).json() as PublicCatalog;
    const left = Object.fromEntries(catalog.events.map((e) => [e.id, e.seatsLeft]));
    expect(left).toEqual({ [series[0]!.id]: 2, [single.id]: 1, [open.id]: null });
    for (const e of catalog.events)
      expect((await call(owner, "GET", `/v1/public/orgs/${owner.slug}/events/${e.id}`)).json().seatsLeft).toBe(
        e.seatsLeft,
      );

    const measure = () =>
      withTenant(ctx.services.sql, { tenantId: owner.user.tenantId }, async (tx) => {
        const rows = await publicEvents(tx);
        const c = counting(tx);
        await publicAvailabilities(c.tx, rows);
        return { sessions: rows.length, calls: c.calls() };
      });
    const before = await measure();
    for (const n of [4, 5, 6])
      await call(trainer, "POST", "/v1/live-sessions", {
        title: `Noch ${n}`,
        visibility: "public",
        capacity: n,
        scheduledStart: days(n),
      });
    const after = await measure();
    expect([before.sessions, after.sessions]).toEqual([3, 6]);
    expect(after.calls).toBe(before.calls);
  });
});
