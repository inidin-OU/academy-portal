/**
 * Pinning tests for the third phase of the HR sync (hr/sync.ts, compare) and its guard: people no longer in the HR
 * system get their missing counter raised and are suspended at two (capped at 100, never without deactivate), and a
 * snapshot with fewer than half of the known people changes nothing.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestContext } from "./helpers.js";
import { item, pinOrg } from "./hr-sync-pin-kit.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const FEWER = "Fewer than half of the known people were returned. No changes or missing counters were applied.";

describe("HR sync pins: people missing from the HR system", () => {
  it("raises the counter, suspends at two, caps it at 100, and reactivates who comes back", async () => {
    const f = await pinOrg(ctx, 4);
    const u3 = f.users[3]!;
    await f.confirm();
    const all = f.people;
    f.people = all.slice(0, 3);
    const known = f.users.slice(0, 3).map((u, i) => item(`p${i}`, u, "unchanged"));
    const missingOf = async () => (await f.links()).find((l) => l.externalId === "p3")!;

    const first = await f.apply();
    expect(first.counts).toEqual({ people: 3, unchanged: 3, skip: 1 });
    expect(await f.items(first.id)).toEqual([...known, item("p3", u3, "skip", [], "missing")]);
    expect(await missingOf()).toMatchObject({ missing: 1, suspendedByHr: false });

    // A preview lists the suspension that is due and writes nothing.
    const preview = await f.preview();
    expect((await f.items(preview.id)).at(-1)).toEqual(item("p3", u3, "deactivate", [], "missing"));
    expect(await missingOf()).toMatchObject({ missing: 1, suspendedByHr: false });
    expect((await f.member(u3.id)).suspendedAt).toBeNull();

    const second = await f.apply();
    expect(second.counts).toEqual({ people: 3, unchanged: 3, deactivate: 1 });
    expect((await f.items(second.id)).at(-1)).toEqual(item("p3", u3, "deactivate", [], "missing"));
    expect(await missingOf()).toMatchObject({ missing: 2, suspendedByHr: true });
    expect((await f.member(u3.id)).suspendedAt).not.toBeNull();
    expect(await f.revoked(u3.id)).not.toBeNull();
    expect(await f.audits(["user.suspended"])).toEqual([
      { action: "user.suspended", target: `user:${u3.id}`, details: { via: "hr", reason: "missing" } },
    ]);

    const third = await f.apply();
    expect((await f.items(third.id)).at(-1)).toEqual(item("p3", u3, "skip", [], "missing"));
    expect(await missingOf()).toMatchObject({ missing: 3 });

    await ctx.services.sql`update hr_person_links set missing = 100 where connection_id = ${f.connectionId}
      and external_id = 'p3'`;
    await f.apply();
    expect(await missingOf()).toMatchObject({ missing: 100 });

    f.people = all;
    const back = await f.apply();
    expect(await f.items(back.id)).toEqual([...known, item("p3", u3, "reactivate")]);
    expect(await missingOf()).toMatchObject({ missing: 0, suspendedByHr: false });
    expect((await f.member(u3.id)).suspendedAt).toBeNull();
  });

  it("without deactivate the counter still rises, but nobody is suspended", async () => {
    const f = await pinOrg(ctx, 3);
    const u2 = f.users[2]!;
    await f.confirm();
    await ctx.services.sql`update hr_connections set deactivate = false where id = ${f.connectionId}`;
    f.people = f.people.slice(0, 2);
    await f.apply();
    const run = await f.apply();
    expect((await f.items(run.id)).at(-1)).toEqual(item("p2", u2, "skip", [], "missing"));
    expect((await f.links()).at(-1)).toMatchObject({ externalId: "p2", missing: 2, suspendedByHr: false });
    expect((await f.member(u2.id)).suspendedAt).toBeNull();
  });

  it("exactly half of the known people pass; fewer fail before anything is written", async () => {
    const f = await pinOrg(ctx, 4);
    await f.confirm();
    const all = f.people;
    f.people = all.slice(0, 2);
    const half = await f.apply();
    expect(half).toMatchObject({ status: "succeeded", counts: { people: 2, unchanged: 2, skip: 2 } });
    const counters = async () => (await f.links()).map((l) => l.missing);
    expect(await counters()).toEqual([0, 0, 1, 1]);

    f.people = all.slice(0, 1);
    const fewer = { status: "failed", error: FEWER, errorCode: "hr_incomplete_snapshot" };
    const preview = await f.preview();
    expect(preview).toMatchObject(fewer);
    expect(preview.counts).toEqual({});
    const [row] = await ctx.services.sql`select preview_fingerprint from hr_runs where id = ${preview.id}`;
    expect(row!.previewFingerprint).toBeNull();
    const applied = await f.apply();
    expect(applied).toMatchObject(fewer);
    expect(applied.counts).toEqual({});
    expect(await f.items(applied.id)).toEqual([]);
    expect(await counters()).toEqual([0, 0, 1, 1]);
  });
});
