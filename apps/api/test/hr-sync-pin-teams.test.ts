/**
 * Pinning tests for the teams the HR sync keeps (hr/sync.ts, syncTeams): one team per location, trimmed, with the
 * active people as synced members; a team that grants a role gives and takes it back; a preview, other fields' teams
 * and people kept out after an erasure stay untouched.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hrIdentityHash } from "../src/hr/privacy.js";
import { createTestApp, type TestContext } from "./helpers.js";
import { person, pinOrg, type PinOrg } from "./hr-sync-pin-kit.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

/** The organisation's HR teams by external id, each with its members (user id and source, by user id). */
async function teams(f: PinOrg) {
  const rows = await ctx.services.sql<{ id: string; name: string; externalId: string; grantsRole: string | null }[]>`
    select id, name, external_id, grants_role from teams where tenant_id = ${f.tid} and source = 'hr'
    order by external_id`;
  const out = [];
  for (const t of rows) {
    const members = await ctx.services.sql<{ userId: string; source: string }[]>`
      select user_id, source from team_members where team_id = ${t.id} order by user_id`;
    out.push({ name: t.name, externalId: t.externalId, grantsRole: t.grantsRole, members: [...members] });
  }
  return out;
}
const synced = (...ids: string[]) => ids.sort().map((userId) => ({ userId, source: "sync" }));
async function hrTeam(f: PinOrg, name: string, externalId: string, grantsRole: string | null = null) {
  const [t] = await ctx.services.sql<
    { id: string }[]
  >`insert into teams (tenant_id, name, source, external_id, grants_role)
    values (${f.tid}, ${name}, 'hr', ${externalId}, ${grantsRole}) returning id`;
  return t!.id;
}

describe("HR sync pins: teams", () => {
  it("one team per trimmed location with its active people; others' teams and a preview stay as they are", async () => {
    const f = await pinOrg(ctx, 3);
    const [u0, u1, u2] = [f.users[0]!, f.users[1]!, f.users[2]!];
    await ctx.services.sql`update hr_connections set teams_from = 'location' where id = ${f.connectionId}`;
    const research = await hrTeam(f, "Research", "department:Research");
    await ctx.services.sql`insert into team_members (tenant_id, team_id, user_id, source)
      values (${f.tid}, ${research}, ${u2.id}, 'sync')`;
    const department = {
      name: "Research",
      externalId: "department:Research",
      grantsRole: null,
      members: synced(u2.id),
    };
    f.people = [
      person("p0", u0.email, { fields: { location: "  Berlin  " } }),
      person("p1", u1.email, { fields: { location: "Berlin" } }),
      person("p2", u2.email, { endDate: "2026-05-31", fields: { location: "Munich" } }),
    ];
    const preview = await f.preview();
    expect(await teams(f)).toEqual([department]);

    await f.apply(preview.id);
    const berlin = (...ids: string[]) => ({
      name: "Berlin",
      externalId: "location:Berlin",
      grantsRole: null,
      members: synced(...ids),
    });
    const munich = (...ids: string[]) => ({
      name: "Munich",
      externalId: "location:Munich",
      grantsRole: null,
      members: synced(...ids),
    });
    expect(await teams(f)).toEqual([department, berlin(u0.id, u1.id)]);

    f.people[1]!.fields.location = "Munich";
    await f.apply();
    expect(await teams(f)).toEqual([department, berlin(u0.id), munich(u1.id)]);

    // Nobody left in Berlin: the team stays, empty.
    f.people[0]!.fields.location = null;
    await f.apply();
    expect(await teams(f)).toEqual([department, berlin(), munich(u1.id)]);
  });

  it("a team that grants a role gives it to who joins and takes it back from who leaves", async () => {
    const f = await pinOrg(ctx, 1);
    const u0 = f.users[0]!;
    await ctx.services.sql`update hr_connections set teams_from = 'location' where id = ${f.connectionId}`;
    const berlin = await hrTeam(f, "Berlin", "location:Berlin", "mentor");
    f.people[0]!.fields.location = "Berlin";
    await f.confirm();
    expect((await f.member(u0.id)).roles).toEqual(["student", "mentor"]);
    const grants = () => ctx.services.sql`select team_id, user_id, role from team_role_grants where user_id = ${u0.id}`;
    expect([...(await grants())]).toEqual([{ teamId: berlin, userId: u0.id, role: "mentor" }]);
    expect(await f.audits(["user.role_granted"])).toEqual([
      { action: "user.role_granted", target: `user:${u0.id}`, details: { role: "mentor", team: berlin, via: "hr" } },
    ]);

    f.people[0]!.fields.location = "Munich";
    await f.apply();
    expect((await f.member(u0.id)).roles).toEqual(["student"]);
    expect(await grants()).toHaveLength(0);
    expect(await teams(f)).toEqual([
      { name: "Berlin", externalId: "location:Berlin", grantsRole: "mentor", members: [] },
      { name: "Munich", externalId: "location:Munich", grantsRole: null, members: synced(u0.id) },
    ]);
    expect(await f.audits(["user.role_withdrawn"])).toEqual([
      { action: "user.role_withdrawn", target: `user:${u0.id}`, details: { role: "mentor", team: berlin, via: "hr" } },
    ]);
  });

  it("a person kept out after an erasure is counted as suppressed and makes no team", async () => {
    const f = await pinOrg(ctx, 1);
    const u0 = f.users[0]!;
    await ctx.services.sql`update hr_connections set teams_from = 'location' where id = ${f.connectionId}`;
    const hash = hrIdentityHash(ctx.services.identities, f.tid, f.connectionId, "x9");
    await ctx.services.sql`insert into hr_erased_people (tenant_id, connection_id, identity_hash)
      values (${f.tid}, ${f.connectionId}, ${hash})`;
    f.people = [
      person("p0", u0.email, { fields: { location: "Berlin" } }),
      person("x9", "xena@unproven.test", { fields: { location: "Hamburg" } }),
    ];
    const done = await f.confirm();
    expect(done.counts).toEqual({ people: 2, suppressed: 1, update: 1 });
    expect((await f.items(done.id)).map((i) => i.externalId)).toEqual(["p0"]);
    expect((await teams(f)).map((t) => t.externalId)).toEqual(["location:Berlin"]);
  });
});
