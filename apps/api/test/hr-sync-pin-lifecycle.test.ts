/**
 * Pinning tests for the second phase of the HR sync (hr/sync.ts, compare): fields, managers and who left. Messages
 * and actions as the phase sets them in turn (identity problem, manager, lifecycle, a refused write), the extra error
 * row written before the main row, created people listed again only on an error, suspending, reactivating and the
 * sign-out marks set after the commit.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestContext } from "./helpers.js";
import { SOME_FAILED, item, person, pinOrg } from "./hr-sync-pin-kit.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

describe("HR sync pins: fields, managers and who left", () => {
  it("an unknown manager is a message, not an action; a known one a change; not owned, ignored", async () => {
    const f = await pinOrg(ctx, 3);
    const [u0, u1, u2] = [f.users[0]!, f.users[1]!, f.users[2]!];
    await f.confirm();
    f.people[0]!.managerExternalId = "nobody";
    f.people[1]!.managerExternalId = "p0";
    f.people[2]!.managerExternalId = null;
    const run = await f.apply();
    expect(run).toMatchObject({ status: "succeeded", error: null });
    expect(run.counts).toEqual({ people: 3, unchanged: 2, update: 1 });
    expect(await f.items(run.id)).toEqual([
      item("p0", u0, "unchanged", [], "manager_not_found"),
      item("p1", u1, "update", ["managerId"]),
      item("p2", u2, "unchanged"),
    ]);
    expect((await f.member(u1.id)).managerId).toBe(u0.id);

    await ctx.services.sql`update hr_connections set owned_fields = '{department}' where id = ${f.connectionId}`;
    const again = await f.apply();
    expect(await f.items(again.id)).toEqual([
      item("p0", u0, "unchanged"),
      item("p1", u1, "unchanged"),
      item("p2", u2, "unchanged"),
    ]);
  });

  it("keeps the identity error when the manager is missing and reports it before a lifecycle change", async () => {
    const f = await pinOrg(ctx, 3);
    const [u0, u1, u2] = [f.users[0]!, f.users[1]!, f.users[2]!];
    await f.confirm();
    await ctx.services.sql`update hr_connections set identity_owned_fields = '{email}' where id = ${f.connectionId}`;
    f.people = [
      person("p0", "olga@unproven.test", { active: false }),
      person("p1", "otto@unproven.test", { managerExternalId: "nobody" }),
      person("p2", null, { fields: { department: "Sales" } }),
    ];
    const run = await f.apply();
    expect(run).toMatchObject({ status: "succeeded", error: SOME_FAILED });
    expect(run.counts).toEqual({ people: 3, error: 3, deactivate: 1 });
    const at = (who: { id: string }, email: string) => ({ id: who.id, email });
    expect(await f.items(run.id)).toEqual([
      item("p0", at(u0, "olga@unproven.test"), "error", ["email"], "domain_not_proven"),
      item("p0", at(u0, "olga@unproven.test"), "deactivate", ["email"], "domain_not_proven"),
      item("p1", at(u1, "otto@unproven.test"), "error", ["email"], "domain_not_proven"),
      // No address while the HR system leads it: an error row, yet the department is still written.
      { ...item("p2", u2, "error", ["department"], "no_email"), email: null },
    ]);
    expect(await f.member(u0.id)).toMatchObject({ email: u0.email });
    expect((await f.member(u0.id)).suspendedAt).not.toBeNull();
    expect((await f.member(u1.id)).suspendedAt).toBeNull();
    expect((await f.member(u2.id)).department).toBe("Sales");
    expect(await f.revoked(u0.id)).not.toBeNull();
    expect(await f.revoked(u1.id)).toBeNull();
  });

  it("keeps the identity error when writing employment also fails", async () => {
    const f = await pinOrg(ctx, 2);
    const [u0, u1] = [f.users[0]!, f.users[1]!];
    await f.confirm();
    await ctx.services.sql`update hr_connections set identity_owned_fields = '{email}' where id = ${f.connectionId}`;
    await ctx.services.sql`update users set suspended_at = now() where id = ${u1.id}`;
    f.people[0] = person("p0", "otto@unproven.test", { managerExternalId: "p1" });
    const run = await f.apply();
    expect(await f.items(run.id)).toContainEqual(
      item("p0", { id: u0.id, email: "otto@unproven.test" }, "error", ["managerId", "email"], "domain_not_proven"),
    );
    expect((await f.member(u0.id)).managerId).toBeNull();
  });

  it("a refused write: an error row, or one before a lifecycle row; a created person is listed again", async () => {
    const f = await pinOrg(ctx, 3);
    const [u0, u1, u2] = [f.users[0]!, f.users[1]!, f.users[2]!];
    const domain = await f.prove();
    await f.confirm();
    // Suspended by hand: not a manager anyone can have, and not reactivated by the sync.
    await ctx.services.sql`update users set suspended_at = now() where id = ${u2.id}`;
    f.people = [
      person("p0", u0.email, { managerExternalId: "p2", fields: { department: "Sales" } }),
      person("p1", u1.email, { active: false, managerExternalId: "p2" }),
      person("p2", u2.email),
      person("n", `nora@${domain}`, { managerExternalId: "p2" }),
    ];
    const run = await f.apply();
    expect(run).toMatchObject({ status: "succeeded", error: SOME_FAILED });
    expect(run.counts).toEqual({ people: 4, create: 1, error: 3, deactivate: 1, unchanged: 1 });
    const [created] = await ctx.services.sql<{ id: string }[]>`select id from users where email = ${`nora@${domain}`}`;
    const nora = { id: created!.id, email: `nora@${domain}` };
    expect(await f.items(run.id)).toEqual([
      item("n", nora, "create", ["department"]),
      item("p0", u0, "error", ["department", "managerId"], "invalid_manager"),
      item("p1", u1, "error", ["managerId"], "invalid_manager"),
      item("p1", u1, "deactivate", ["managerId"], "invalid_manager"),
      item("p2", u2, "unchanged"),
      item("n", nora, "error", ["department", "managerId"], "invalid_manager"),
    ]);
    // The refused write takes the person's other fields with it.
    expect((await f.member(u0.id)).department).toBe("Research");
    expect((await f.member(nora.id)).department).toBeNull();
    expect((await f.member(u1.id)).suspendedAt).not.toBeNull();
    expect((await f.member(u2.id)).suspendedAt).not.toBeNull();
  });

  it("suspends a leaver once, reactivates only whom the sync suspended, and marks the sign-out", async () => {
    const f = await pinOrg(ctx, 2);
    const [u0, u1] = [f.users[0]!, f.users[1]!];
    await f.confirm();
    f.people[0]!.active = false;
    const left = await f.apply();
    expect(await f.items(left.id)).toEqual([item("p0", u0, "deactivate"), item("p1", u1, "unchanged")]);
    expect(await f.links()).toMatchObject([{ externalId: "p0", suspendedByHr: true }, { suspendedByHr: false }]);
    expect((await f.member(u0.id)).suspendedAt).not.toBeNull();
    expect(await f.revoked(u0.id)).not.toBeNull();
    expect(await f.revoked(u1.id)).toBeNull();

    const still = await f.apply();
    expect(await f.items(still.id)).toEqual([item("p0", u0, "unchanged"), item("p1", u1, "unchanged")]);

    await ctx.services.sql`update users set suspended_at = now() where id = ${u1.id}`;
    f.people[0]!.active = true;
    const back = await f.apply();
    expect(back.counts).toEqual({ people: 2, reactivate: 1, unchanged: 1 });
    expect(await f.items(back.id)).toEqual([item("p0", u0, "reactivate"), item("p1", u1, "unchanged")]);
    expect((await f.member(u0.id)).suspendedAt).toBeNull();
    expect((await f.member(u1.id)).suspendedAt).not.toBeNull();
    expect(await f.links()).toMatchObject([{ externalId: "p0", suspendedByHr: false }, { suspendedByHr: false }]);
    expect(await f.audits(["user.suspended", "user.reactivated"])).toEqual([
      { action: "user.suspended", target: `user:${u0.id}`, details: { via: "hr" } },
      { action: "user.reactivated", target: `user:${u0.id}`, details: { via: "hr" } },
    ]);
  });

  it("a preview suspends nobody; without deactivate a leaver stays, yet the sync still reactivates", async () => {
    const f = await pinOrg(ctx, 2);
    const [u0, u1] = [f.users[0]!, f.users[1]!];
    await f.confirm();
    f.people[0]!.active = false;
    const preview = await f.preview();
    expect(await f.items(preview.id)).toEqual([item("p0", u0, "deactivate"), item("p1", u1, "unchanged")]);
    expect((await f.member(u0.id)).suspendedAt).toBeNull();
    expect(await f.revoked(u0.id)).toBeNull();
    await f.apply();

    await ctx.services.sql`update hr_connections set deactivate = false where id = ${f.connectionId}`;
    f.people[0]!.active = true;
    f.people[1]!.endDate = "2026-05-31";
    const run = await f.apply();
    expect(await f.items(run.id)).toEqual([item("p0", u0, "reactivate"), item("p1", u1, "unchanged")]);
    expect((await f.member(u1.id)).suspendedAt).toBeNull();
    expect(await f.revoked(u1.id)).toBeNull();
  });
});
