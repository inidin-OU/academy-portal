import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ageGroups,
  engagementKinds,
  type AuthResponse,
  type BulkInviteResult,
  type MyAgeView,
  type PersonView,
} from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { withTenant } from "../src/db/client.js";
import { presetEngagement } from "../src/modules/age/routes.js";
import {
  addUser,
  bearer,
  createTestApp,
  offerAiToLearners,
  operatorSession,
  signup,
  uniqueSlug,
  type TestContext,
  signupWith as signupAndConfirm,
} from "./helpers.js";

let ctx: TestContext;

beforeAll(async () => {
  // The learner policy is what this file tests (ADR 0216); the others leave it off.
  ctx = await createTestApp({ ai: { ...loadConfig().ai, agePolicy: true } });
});
afterAll(async () => {
  await ctx.close();
});

const call = (u: AuthResponse, method: "GET" | "PUT" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const myAge = async (u: AuthResponse) => (await call(u, "GET", "/v1/me/age")).json() as MyAgeView;
/** A turn with the companion: the AI behind it is the test's fake model. */
async function ask(u: AuthResponse) {
  const conversation = (await call(u, "POST", "/v1/mentor/conversations", {})).json().conversation as { id: string };
  return call(u, "POST", `/v1/mentor/conversations/${conversation.id}/messages`, { text: "Was ist ein Pod?" });
}

describe("organisation kinds, age groups and status (ADR 0216)", () => {
  it("defines the groups and statuses as the contracts do", async () => {
    const groups = await ctx.services.sql<{ key: string }[]>`select key from age_groups order by sort`;
    expect(groups.map((g) => g.key)).toEqual([...ageGroups]);
    const statuses = await ctx.services.sql<{ key: string }[]>`select key from engagement_kinds order by sort`;
    expect(statuses.map((s) => s.key)).toEqual([...engagementKinds]);
  });

  it("keeps the AI closed until age group and status are known, then opens it for adults", async () => {
    const owner = await signup(ctx.app);
    const [t] = await ctx.services.sql<{ kind: string }[]>`select kind from tenants where slug = ${owner.slug}`;
    expect(t!.kind).toBe("business");
    expect(await myAge(owner)).toMatchObject({
      ageGroup: null,
      managed: true,
      needs: ["age", "engagement"],
      ai: { allowed: false, reason: "age_required" },
      ageOptions: ["14_15", "16_17", "18_plus"],
    });
    const closed = await ask(owner);
    expect(closed.statusCode).toBe(403);
    expect(closed.json().error).toBe("age_required");

    const saved = await call(owner, "PUT", "/v1/me/age", { ageGroup: "18_plus", engagement: "manager" });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json()).toMatchObject({
      ageGroup: "18_plus",
      engagement: "manager",
      engagementSource: "self",
      needs: [],
      ai: { allowed: true, reason: null },
    });
    expect((await ask(owner)).statusCode).toBe(200);
  });

  it("takes the owner's confirmation at signup, and the organisation's for the people it invites", async () => {
    const slug = uniqueSlug();
    const res = await signupAndConfirm(ctx.app, {
      tenantName: `Org ${slug}`,
      tenantSlug: slug,
      ownerName: "Owner",
      ownerEmail: `owner@${slug}.test`,
      ownerAdult: true,
    });
    const owner = { ...(res.json() as AuthResponse), slug };
    expect(await myAge(owner)).toMatchObject({ ageGroup: "18_plus", self: "18_plus", needs: ["engagement"] });
    await call(owner, "PUT", "/v1/me/age", { ageGroup: "18_plus", engagement: "manager" });

    const invited = await call(owner, "POST", "/v1/users", {
      email: `azubi@${slug}.test`,
      name: "Ada Azubi",
      roles: ["student"],
      ageGroup: "16_17",
      engagement: "apprentice",
    });
    expect(invited.statusCode, invited.body).toBe(201);
    const people = (await call(owner, "GET", "/v1/users")).json().users as PersonView[];
    expect(people.find((p) => p.email === `azubi@${slug}.test`)).toMatchObject({
      ageGroup: "16_17",
      engagement: "apprentice",
      ageConflict: false,
    });
  });

  it("lets the younger statement count, keeps minors out of the AI, and an organisation's status its own", async () => {
    const owner = await signup(ctx.app);
    await offerAiToLearners(ctx.app, owner);
    const azubi = await addUser(ctx.app, owner, "student");
    const set = await call(owner, "PUT", `/v1/admin/people/${azubi.user.id}/age`, {
      ageGroup: "16_17",
      engagement: "apprentice",
    });
    expect(set.statusCode, set.body).toBe(200);
    expect(await myAge(azubi)).toMatchObject({
      ageGroup: "16_17",
      organisation: "16_17",
      needs: [],
      ai: { allowed: false, reason: "minor_not_enabled" },
    });
    expect((await ask(azubi)).json().error).toBe("minor_not_enabled");

    // Saying 18 doesn't lift it: the younger counts, and the organisation sees the difference.
    const said = await call(azubi, "PUT", "/v1/me/age", { ageGroup: "18_plus" });
    expect(said.json()).toMatchObject({ ageGroup: "16_17", self: "18_plus", conflict: true, ai: { allowed: false } });
    const people = (await call(owner, "GET", "/v1/users")).json().users as PersonView[];
    expect(people.find((p) => p.id === azubi.user.id)).toMatchObject({ ageGroup: "16_17", ageConflict: true });
    // The status the organisation set stays its own.
    expect((await call(azubi, "PUT", "/v1/me/age", { ageGroup: "16_17", engagement: "employee" })).json().error).toBe(
      "set_by_organisation",
    );

    // Someone who said they are under 18 can't move themselves out of it.
    const other = await addUser(ctx.app, owner, "student");
    expect(
      (await call(other, "PUT", "/v1/me/age", { ageGroup: "14_15", engagement: "pupil_internship" })).statusCode,
    ).toBe(200);
    expect((await call(other, "PUT", "/v1/me/age", { ageGroup: "18_plus" })).json().error).toBe(
      "ask_your_organisation",
    );
    // Their organisation can.
    expect(
      (
        await call(owner, "PUT", `/v1/admin/people/${other.user.id}/age`, {
          ageGroup: "18_plus",
          engagement: "employee",
        })
      ).statusCode,
    ).toBe(200);
  });

  it("refuses ages and statuses a company can't have", async () => {
    const owner = await signup(ctx.app);
    const p = await addUser(ctx.app, owner, "student");
    expect((await call(owner, "PUT", `/v1/admin/people/${p.user.id}/age`, { ageGroup: "10_13" })).json().error).toBe(
      "age_group_not_allowed",
    );
    expect(
      (
        await call(owner, "PUT", `/v1/admin/people/${p.user.id}/age`, { ageGroup: "16_17", engagement: "trainee" })
      ).json().error,
    ).toBe("engagement_too_young");
    expect((await call(p, "PUT", "/v1/me/age", { ageGroup: "6_9" })).json().error).toBe("age_group_not_allowed");
  });

  it("keeps free learners to 18 and over", async () => {
    const learner = await operatorSession(ctx, `free-${uniqueSlug()}@platform.test`);
    expect(await myAge(learner)).toMatchObject({
      managed: false,
      needs: ["age"],
      ageOptions: ["18_plus"],
      engagementOptions: [],
    });
    expect((await call(learner, "PUT", "/v1/me/age", { ageGroup: "16_17" })).json().error).toBe("adults_only");
    expect((await call(learner, "PUT", "/v1/me/age", { ageGroup: "18_plus" })).json()).toMatchObject({
      ageGroup: "18_plus",
      needs: [],
      ai: { allowed: true },
    });

    // A free learner's signup with the confirmation.
    const email = `adult-${uniqueSlug()}@example.test`;
    expect(
      (await ctx.app.inject({ method: "POST", url: "/v1/accounts", payload: { name: "Ada", email, adult: true } }))
        .statusCode,
    ).toBe(202);
    const [row] = await ctx.services.sql<
      { selfGroup: string }[]
    >`select s.self_group from account_age_status s join accounts a on a.id = s.account_id where a.email = ${email}`;
    expect(row!.selfGroup).toBe("18_plus");
  });

  it("imports age groups and statuses, shows minors in the preview, and leaves out what a list leaves out", async () => {
    const owner = await signup(ctx.app);
    const rows = [
      { name: "Ada Azubi", email: `ada@${owner.slug}.test`, role: "student", ageGroup: "16-17", status: "Azubi" },
      { name: "Kai Kind", email: `kai@${owner.slug}.test`, role: "student", ageGroup: "10_13", status: "apprentice" },
      {
        name: "Eva Erwachsen",
        email: `eva@${owner.slug}.test`,
        role: "student",
        ageGroup: "18+",
        status: "Werkstudentin",
      },
      { name: "Olaf Ohne", email: `olaf@${owner.slug}.test`, role: "student" },
    ];
    const preview = (
      await call(owner, "POST", "/v1/users/bulk-invite", { rows, dryRun: true })
    ).json() as BulkInviteResult;
    expect(
      preview.rows.map((r) => [
        r.outcome,
        r.problem ?? null,
        r.ageGroup ?? null,
        r.engagement ?? null,
        r.minor ?? null,
      ]),
    ).toEqual([
      ["invite", null, "16_17", "apprentice", true],
      ["invalid", "ageGroup", null, null, null],
      ["invite", null, "18_plus", "working_student", false],
      ["invite", null, null, null, null],
    ]);
    await call(owner, "POST", "/v1/users/bulk-invite", {
      rows: rows.filter((r) => r.name !== "Kai Kind"),
      dryRun: false,
    });
    let people = (await call(owner, "GET", "/v1/users")).json().users as PersonView[];
    expect(people.find((p) => p.email === `ada@${owner.slug}.test`)).toMatchObject({
      ageGroup: "16_17",
      engagement: "apprentice",
    });
    expect(people.find((p) => p.email === `olaf@${owner.slug}.test`)).toMatchObject({
      ageGroup: null,
      engagement: null,
    });
    // A second list without the columns leaves them as they are.
    await call(owner, "POST", "/v1/users/bulk-invite", {
      rows: [{ name: "Ada Azubi", email: `ada@${owner.slug}.test`, role: "student" }],
      dryRun: false,
    });
    people = (await call(owner, "GET", "/v1/users")).json().users as PersonView[];
    expect(people.find((p) => p.email === `ada@${owner.slug}.test`)).toMatchObject({
      ageGroup: "16_17",
      engagement: "apprentice",
    });
  });

  it("lets a rule preset a status while none is set", async () => {
    const owner = await signup(ctx.app);
    const p = await addUser(ctx.app, owner, "student");
    const tenantId = owner.user.tenantId;
    expect(
      await withTenant(ctx.services.sql, { tenantId }, (tx) => presetEngagement(tx, p.user.id, "apprentice")),
    ).toBe("set");
    expect(await withTenant(ctx.services.sql, { tenantId }, (tx) => presetEngagement(tx, p.user.id, "employee"))).toBe(
      "already",
    );
    expect(await myAge(p)).toMatchObject({
      engagement: "apprentice",
      engagementSource: "organisation",
      needs: ["age"],
    });
    const rule = await call(owner, "POST", "/v1/rules", {
      name: "Azubis",
      trigger: { type: "person_new" },
      conditions: [{ field: "jobTitle", op: "contains", values: ["Auszubildend"] }],
      actions: [{ type: "set_status", engagement: "apprentice" }],
    });
    expect(rule.statusCode, rule.body).toBeLessThan(300);
  });
});
