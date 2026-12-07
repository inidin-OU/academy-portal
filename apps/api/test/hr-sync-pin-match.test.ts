/**
 * Pinning tests for the first phase of the HR sync (hr/sync.ts, compare): who each person is here. The item rows in
 * the order they are written (first phase before the second), the employee-number errors, the order in which a
 * person not found is skipped or refused, what creating a person writes, and item rows in chunks of 500.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestContext } from "./helpers.js";
import { DAY, SOME_FAILED, item, person, pinOrg } from "./hr-sync-pin-kit.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

describe("HR sync pins: who each person is", () => {
  it("by employee number: a missing number and a shared one are errors; a linked person is not checked", async () => {
    const f = await pinOrg(ctx, 3);
    const [u0, u1, u2] = [f.users[0]!, f.users[1]!, f.users[2]!];
    await ctx.services.sql`update hr_connections set match_by = 'employee_number' where id = ${f.connectionId}`;
    await ctx.services.sql`update users set employee_number = '0042' where id in ${ctx.services.sql([u1.id, u2.id])}`;
    f.people = [
      person("p0", u0.email),
      person("p1", u1.email, { fields: { department: "Research", employeeNumber: "0042" } }),
      // A number nobody here has: not matched, so it goes on to the checks for new people.
      person("p2", u2.email, { fields: { department: "Research", employeeNumber: "0099" } }),
    ];
    const first = await f.preview();
    expect(first).toMatchObject({ status: "succeeded", error: SOME_FAILED, errorCode: null });
    expect(first.counts).toEqual({ people: 3, error: 2, skip: 1 });
    const errorOf = (externalId: string, email: string, message: string) => ({
      externalId,
      email,
      userId: null,
      action: "error",
      fields: ["employeeNumber"],
      message,
    });
    expect(await f.items(first.id)).toEqual([
      errorOf("p0", u0.email, "employee_number_missing"),
      errorOf("p1", u1.email, "employee_number_ambiguous"),
      { ...item("p2", null, "skip", [], "domain_not_proven"), email: u2.email },
    ]);

    // Linked: found through the link, whatever its number; its row comes in the second phase, after the first's.
    await ctx.services.sql`insert into hr_person_links (tenant_id, connection_id, external_id, user_id)
      values (${f.tid}, ${f.connectionId}, 'p0', ${u0.id})`;
    const second = await f.preview();
    expect(second.counts).toEqual({ people: 3, error: 1, skip: 1, update: 1 });
    expect(await f.items(second.id)).toEqual([
      errorOf("p1", u1.email, "employee_number_ambiguous"),
      { ...item("p2", null, "skip", [], "domain_not_proven"), email: u2.email },
      item("p0", u0, "update", ["department"]),
    ]);
  });

  it("someone not found is skipped as left before not_here, an address error, then domain_not_proven", async () => {
    const f = await pinOrg(ctx, 0);
    const domain = await f.prove();
    f.people = [
      person("n1", null, { active: false }),
      person("n2", `nell@${domain}`, { endDate: "2026-05-31" }),
      // The last day of employment is today: not left yet.
      person("n3", null, { endDate: DAY }),
      person("n4", "not-an-address"),
      person("n5", "nina@unproven.test"),
      person("n6", `nora@${domain}`, { fields: { department: "Research", location: "Berlin" } }),
    ];
    const skipped = (externalId: string, email: string | null, message: string) => ({
      ...item(externalId, null, "skip", [], message),
      email,
    });
    const refused = (externalId: string, email: string | null) => ({
      ...item(externalId, null, "error", [], "no_email"),
      email,
    });
    const run = await f.preview();
    expect(run).toMatchObject({ status: "succeeded", error: SOME_FAILED });
    expect(run.counts).toEqual({ people: 6, skip: 3, error: 2, create: 1 });
    expect(await f.items(run.id)).toEqual([
      skipped("n1", null, "left"),
      skipped("n2", `nell@${domain}`, "left"),
      refused("n3", null),
      refused("n4", "not-an-address"),
      skipped("n5", "nina@unproven.test", "domain_not_proven"),
      { ...item("n6", null, "create", ["department", "location"]), email: `nora@${domain}` },
    ]);

    // No new people: everyone who has not left is not_here, with or without an address.
    await ctx.services.sql`update hr_connections set create_people = false where id = ${f.connectionId}`;
    const off = await f.preview();
    expect(off).toMatchObject({ status: "succeeded", error: null });
    expect(off.counts).toEqual({ people: 6, skip: 6 });
    expect(await f.items(off.id)).toEqual([
      skipped("n1", null, "left"),
      skipped("n2", `nell@${domain}`, "left"),
      skipped("n3", null, "not_here"),
      skipped("n4", "not-an-address", "not_here"),
      skipped("n5", "nina@unproven.test", "not_here"),
      skipped("n6", `nora@${domain}`, "not_here"),
    ]);
  });

  it("a preview creates nobody and keeps a fingerprint; the apply creates, links and audits", async () => {
    const f = await pinOrg(ctx, 1);
    const u0 = f.users[0]!;
    const domain = await f.prove();
    const nora = `nora@${domain}`;
    const kai = `kai@${domain}`;
    f.people = [
      person("p0", u0.email),
      person("n1", nora, { name: "Nora van Example" }),
      // A family name alone is sufficient for the new member's display name.
      person("n2", kai, { name: null, lastName: "Kern" }),
    ];
    const preview = await f.preview();
    expect(preview.counts).toEqual({ people: 3, create: 2, update: 1 });
    expect(await f.items(preview.id)).toEqual([
      { ...item("n1", null, "create", ["department"]), email: nora },
      { ...item("n2", null, "create", ["department"]), email: kai },
      item("p0", u0, "update", ["department"]),
    ]);
    const [kept] = await ctx.services.sql`select preview_fingerprint from hr_runs where id = ${preview.id}`;
    expect(kept!.previewFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(await ctx.services.sql`select id from users where email in ${ctx.services.sql([nora, kai])}`).toHaveLength(
      0,
    );
    expect(await f.links()).toEqual([]);

    const applied = await f.apply(preview.id);
    expect(applied).toMatchObject({ status: "succeeded", error: null });
    expect(applied.counts).toEqual({ people: 3, create: 2, update: 1 });
    const ids = await ctx.services.sql<{ id: string; email: string }[]>`select id, email from users
      where email in ${ctx.services.sql([nora, kai])}`;
    const n1 = ids.find((u) => u.email === nora)!;
    const n2 = ids.find((u) => u.email === kai)!;
    // A created person has one row: the second phase writes their fields but lists them only on an error.
    expect(await f.items(applied.id)).toEqual([
      item("n1", n1, "create", ["department"]),
      item("n2", n2, "create", ["department"]),
      item("p0", u0, "update", ["department"]),
    ]);
    const [own] = await ctx.services.sql`select preview_fingerprint from hr_runs where id = ${applied.id}`;
    expect(own!.previewFingerprint).toBeNull();
    expect(await f.member(n1.id)).toMatchObject({
      firstName: "Nora van",
      lastName: "Example",
      name: "Nora van Example",
      roles: ["student"],
      department: "Research",
    });
    expect(await f.member(n2.id)).toMatchObject({ firstName: "", lastName: "Kern", name: "Kern" });
    expect(await f.links()).toEqual([
      { externalId: "n1", userId: n1.id, missing: 0, suspendedByHr: false },
      { externalId: "n2", userId: n2.id, missing: 0, suspendedByHr: false },
      { externalId: "p0", userId: u0.id, missing: 0, suspendedByHr: false },
    ]);
    const [tenant] = await ctx.services.sql<{ name: string }[]>`select name from tenants where id = ${f.tid}`;
    expect(await f.audits(["user.provisioned"])).toEqual([
      { action: "user.provisioned", target: `user:${n1.id}`, details: { via: "hr", organisation: tenant!.name } },
      { action: "user.provisioned", target: `user:${n2.id}`, details: { via: "hr", organisation: tenant!.name } },
    ]);
  });

  it("writes more than 500 item rows in chunks, in the people's order", async () => {
    const f = await pinOrg(ctx, 0);
    await ctx.services.sql`update hr_connections set create_people = false where id = ${f.connectionId}`;
    const ids = Array.from({ length: 1001 }, (_, i) => `x${String(i).padStart(4, "0")}`);
    // Not in id order: the rows keep the order the people came in.
    ids.reverse();
    f.people = ids.map((id) => person(id, `${id}@nowhere.test`));
    const run = await f.preview();
    expect(run.status).toBe("succeeded");
    expect(run.counts).toEqual({ people: 1001, skip: 1001 });
    const rows = await f.items(run.id);
    expect(rows.map((r) => r.externalId)).toEqual(ids);
    expect(new Set(rows.map((r) => `${r.action}:${r.message}`))).toEqual(new Set(["skip:not_here"]));
  });
});
