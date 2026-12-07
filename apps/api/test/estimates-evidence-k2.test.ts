import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AuthResponse,
  JobSkill,
  MyLanguagesView,
  OrgAiFunctionsView,
  SkillDevelopment,
  SkillMatrix,
} from "@academy/contracts";
import type { Claims } from "../src/auth/plugin.js";
import { loadConfig } from "../src/config.js";
import { withTenant } from "../src/db/client.js";
import { fitTenantSkills } from "../src/adaptive/fitting.js";
import { buildExport } from "../src/modules/organisation/export.js";
import { unzipStored } from "../src/interop/zip.js";
import { ESTIMATE_WITHHELD } from "../src/policy/person-rights.js";
import {
  addUser,
  bearer,
  catalogLearner,
  createTestApp,
  offerAiToLearners,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";

/**
 * ADR 0301: old estimates of a person who objects to profiling or restricts evaluation
 * are withheld from every use for others, kept for the person; learning evidence is off until the
 * organisation documents it and the person chooses it; a placement runs only on the person's start.
 */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ ai: { ...loadConfig().ai, agePolicy: true } });
}, 120_000);
afterAll(async () => {
  await ctx.close();
});

type Who = AuthResponse | string;
const call = (u: Who, method: "GET" | "PUT" | "POST" | "PATCH", url: string, payload?: object) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(typeof u === "string" ? u : u.token),
    ...(payload ? { payload } : {}),
  });
const viaToken = (u: AuthResponse) => {
  const { iat: _iat, exp: _exp, ...claims } = ctx.app.jwt.decode(u.token) as Claims & { iat?: number; exp?: number };
  return ctx.app.jwt.sign({ ...claims, via: "access_token" }, { expiresIn: "5m" });
};
const DOCUMENTED = { confirmed: true, note: "Record of processing, entry 12; DPIA of 3 Nov 2026" } as const;

/** An organisation, a manager, two learners with one job profile skill and a staff estimate of 0.3 each. */
async function team() {
  const owner = await signup(ctx.app);
  const lead = await addUser(ctx.app, owner, "student");
  const learner = await addUser(ctx.app, owner, "student");
  const other = await addUser(ctx.app, owner, "student");
  for (const u of [learner, other])
    expect(
      (
        await call(owner, "PATCH", `/v1/admin/employment/${u.user.id}`, {
          managerId: lead.user.id,
          jobTitle: "Engineer",
        })
      ).statusCode,
    ).toBe(200);
  const skill = (
    await call(owner, "POST", "/v1/job-profiles/skills", { key: "incident-response", name: "Incident response" })
  ).json().skill as JobSkill;
  const profile = (
    await call(owner, "POST", "/v1/job-profiles", {
      name: "Operations",
      description: "Respond",
      targets: [{ skillId: skill.id, level: 3 }],
    })
  ).json().profile as { id: string };
  for (const u of [learner, other])
    expect(
      (
        await call(lead, "PUT", `/v1/skill-development/${u.user.id}/profile`, {
          profileId: profile.id,
          previousProfileId: null,
        })
      ).statusCode,
    ).toBe(200);
  // The organisation shows staff the learning estimate (ADR 0328).
  expect(
    (await call(owner, "PUT", "/v1/admin/staff-estimate", { enabled: true, notForPerformanceEvaluation: true }))
      .statusCode,
  ).toBe(200);
  const tenantId = owner.user.tenantId;
  for (const u of [learner, other])
    await ctx.services
      .sql`insert into mastery (tenant_id, user_id, skill_id, p_mastery, evidence_count, staff_p_mastery, staff_evidence_count)
      values (${tenantId}, ${u.user.id}, ${skill.id}, 0.3, 4, 0.3, 4)`;
  return { owner, lead, learner, other, skill, tenantId };
}

const development = async (actor: AuthResponse, target: AuthResponse) =>
  (await call(actor, "GET", `/v1/skill-development/${target.user.id}`)).json() as SkillDevelopment;

async function organisationExport(tenantId: string, owner: AuthResponse) {
  const [job] = await ctx.services.sql<
    { id: string }[]
  >`insert into organisation_exports (tenant_id, requested_by) values (${tenantId}, ${owner.user.id}) returning id`;
  const built = await buildExport(
    { sql: ctx.services.sql, store: ctx.services.store, keyring: ctx.services.keyring },
    tenantId,
    job!.id,
  );
  // Built here directly: the job mustn't stay pending, or the export sweep of other test files takes it first.
  await ctx.services.sql`delete from organisation_exports where id = ${job!.id}`;
  const body = await ctx.services.store.get(built.key);
  const parts: Buffer[] = [];
  for await (const c of body!) parts.push(Buffer.isBuffer(c) ? c : Buffer.from(c as string));
  const files = unzipStored(Buffer.concat(parts));
  const rows = files
    .get("tables/mastery.jsonl")!
    .toString()
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as { userId: string; staffPMastery: unknown });
  return { rows, readme: files.get("README.txt")!.toString() };
}

describe("estimates after an objection (question 8, ADR 0301)", () => {
  it("erases the estimates of a person who objects, in every view and export, and keeps the course work", async () => {
    const t = await team();
    expect((await development(t.lead, t.learner)).skills[0]).toMatchObject({
      learningEstimate: expect.closeTo(0.3),
      learningEstimateWithheld: false,
    });
    const attemptsBefore = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from quiz_attempts where user_id = ${t.learner.user.id}`;

    expect((await call(t.learner, "PUT", "/v1/me/rights/profiling", { objected: true })).statusCode).toBe(200);

    // Erased (Art. 17(1)(c)): estimates and their history; quiz attempts stay as course work.
    const left = async (table: "mastery" | "mastery_evidence") =>
      (
        await ctx.services.sql<
          { n: number }[]
        >`select count(*)::int as n from ${ctx.services.sql(table)} where user_id = ${t.learner.user.id}`
      )[0]!.n;
    expect(await left("mastery")).toBe(0);
    expect(await left("mastery_evidence")).toBe(0);
    expect(
      (
        await ctx.services.sql<
          { n: number }[]
        >`select count(*)::int as n from quiz_attempts where user_id = ${t.learner.user.id}`
      )[0]!.n,
    ).toBe(attemptsBefore[0]!.n);

    // The manager's views: "not available", never a zero; the other learner unchanged.
    expect((await development(t.lead, t.learner)).skills[0]).toMatchObject({
      learningEstimate: null,
      learningEvidence: 0,
      learningEstimateWithheld: true,
    });
    expect((await development(t.lead, t.other)).skills[0]).toMatchObject({
      learningEstimate: expect.closeTo(0.3),
      learningEstimateWithheld: false,
    });
    const matrix = (await call(t.lead, "GET", "/v1/skill-development/matrix")).json() as SkillMatrix;
    const row = (id: string) => matrix.people.find((p) => p.person.userId === id)!.skills[0]!;
    expect(row(t.learner.user.id)).toMatchObject({ learningEstimate: null, learningEstimateWithheld: true });
    expect(row(t.other.user.id)).toMatchObject({
      learningEstimate: expect.closeTo(0.3),
      learningEstimateWithheld: false,
    });

    // Exports: nothing left of the person's estimates; the other learner's stay.
    const byAdmin = (await call(t.owner, "GET", `/v1/admin/users/${t.learner.user.id}/export`)).json();
    expect(byAdmin.learning.mastery).toBe(ESTIMATE_WITHHELD);
    expect((await call(t.owner, "GET", `/v1/admin/users/${t.other.user.id}/export`)).json().learning.mastery).toEqual([
      expect.objectContaining({ staffPMastery: expect.closeTo(0.3) }),
    ]);
    expect((await call(t.learner, "GET", "/v1/me/export")).json().learning.mastery).toEqual([]);
    const { rows } = await organisationExport(t.tenantId, t.owner);
    expect(rows.find((r) => r.userId === t.learner.user.id)).toBeUndefined();
    expect(rows.find((r) => r.userId === t.other.user.id)!.staffPMastery).toBeCloseTo(0.3);

    // Not recalculated from: the fitting of the organisation's model leaves the person's answers out.
    await ctx.services
      .sql`insert into mastery_evidence (tenant_id, user_id, skill_id, source, correct, p_before, p_after)
      values (${t.tenantId}, ${t.learner.user.id}, ${t.skill.id}, 'quiz', true, 0.2, 0.3), (${t.tenantId}, ${t.other.user.id}, ${t.skill.id}, 'quiz', false, 0.3, 0.3)`;
    const fit = await withTenant(ctx.services.sql, { tenantId: t.tenantId }, (tx) => fitTenantSkills(tx, t.tenantId));
    expect(fit.find((f) => f.key === "incident-response")).toMatchObject({ learners: 1, observations: 1 });

    // Withdrawing the objection brings nothing back: new estimates come only from new learning.
    expect((await call(t.learner, "PUT", "/v1/me/rights/profiling", { objected: false })).statusCode).toBe(200);
    expect((await development(t.lead, t.learner)).skills[0]).toMatchObject({ learningEstimateWithheld: false });
  });

  it("withholds them too while the person restricts the purpose evaluation", async () => {
    const t = await team();
    const set = await call(t.learner, "PUT", "/v1/me/rights/restriction", {
      restricted: true,
      ground: "objection",
      purposes: ["evaluation"],
    });
    expect(set.statusCode, set.body).toBe(200);
    expect((await development(t.lead, t.learner)).skills[0]).toMatchObject({
      learningEstimate: null,
      learningEstimateWithheld: true,
    });
    expect((await call(t.owner, "GET", `/v1/admin/users/${t.learner.user.id}/export`)).json().learning.mastery).toBe(
      ESTIMATE_WITHHELD,
    );
    const { rows } = await organisationExport(t.tenantId, t.owner);
    expect(rows.find((r) => r.userId === t.learner.user.id)!.staffPMastery).toBe(`[${ESTIMATE_WITHHELD}]`);
    expect(rows.find((r) => r.userId === t.other.user.id)!.staffPMastery).toBeCloseTo(0.3);
  });
});

async function adult() {
  const owner = await signup(ctx.app);
  await call(owner, "PUT", "/v1/me/age", { ageGroup: "18_plus", engagement: "manager" });
  return owner;
}
async function practised(u: AuthResponse) {
  await call(u, "POST", "/v1/companion/languages", { language: "fr", level: "A1" });
  const s = (
    await call(u, "POST", "/v1/companion/languages/fr/sessions", { mode: "guided", goal: "Im Café bestellen" })
  ).json().session as { id: string; conversationId: string };
  await call(u, "POST", `/v1/mentor/conversations/${s.conversationId}/messages`, {
    text: "Je voudrais un café",
    sessionId: s.id,
  });
  return s;
}
const evidenceRows = async (u: AuthResponse) =>
  (
    await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from language_evidence where user_id = ${u.user.id}`
  )[0]!.n;

describe("learning evidence and placement (question 1, ADR 0301)", () => {
  it("is off for a new organisation until an administrator confirms its documentation, which the switch and the audit log keep", async () => {
    const owner = await adult();
    expect((await call(owner, "GET", "/v1/admin/ai-functions")).json()).toMatchObject({
      functions: { evidence: false },
      evidenceDocumentation: null,
    });
    const [t] = await ctx.services.sql<
      { off: string[] }[]
    >`select ai_functions_off as off from tenants where id = ${owner.user.tenantId}`;
    expect(t!.off).toEqual(["evidence"]);

    const bare = await call(owner, "PUT", "/v1/admin/ai-functions", { functions: { evidence: true } });
    expect([bare.statusCode, bare.json().error]).toEqual([422, "evidence_documentation_required"]);
    expect(
      (
        await call(owner, "PUT", "/v1/admin/ai-functions", {
          functions: { evidence: true },
          evidenceDocumented: { confirmed: true, note: "short" },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await call(owner, "PUT", "/v1/admin/ai-functions", {
          functions: { evidence: true },
          evidenceDocumented: { confirmed: false, note: DOCUMENTED.note },
        })
      ).statusCode,
    ).toBe(400);
    // An access token can't switch it, with or without a confirmation.
    expect(
      (
        await call(viaToken(owner), "PUT", "/v1/admin/ai-functions", {
          functions: { evidence: true },
          evidenceDocumented: DOCUMENTED,
        })
      ).statusCode,
    ).toBe(403);

    const on = await call(owner, "PUT", "/v1/admin/ai-functions", {
      functions: { evidence: true },
      evidenceDocumented: DOCUMENTED,
    });
    expect(on.statusCode, on.body).toBe(200);
    const view = on.json() as OrgAiFunctionsView;
    expect(view.functions.evidence).toBe(true);
    expect(view.evidenceDocumentation).toMatchObject({
      note: DOCUMENTED.note,
      byName: expect.any(String),
      at: expect.any(String),
    });
    const [entry] = await ctx.services.sql<{ details: Record<string, unknown> }[]>`
      select details from audit_log where tenant_id = ${owner.user.tenantId} and action = 'ai_functions.changed' order by created_at desc limit 1`;
    expect(entry!.details).toEqual({ evidence: true, evidenceDocumented: DOCUMENTED.note });

    // Off again needs nothing; the record stays as history; on again needs a fresh confirmation.
    expect(
      (await call(owner, "PUT", "/v1/admin/ai-functions", { functions: { evidence: false } })).json().functions
        .evidence,
    ).toBe(false);
    expect((await call(owner, "PUT", "/v1/admin/ai-functions", { functions: { evidence: true } })).statusCode).toBe(
      422,
    );
    // Other switches change without it.
    expect((await call(owner, "PUT", "/v1/admin/ai-functions", { functions: { placement: false } })).statusCode).toBe(
      200,
    );
  });

  it("records evidence only when the organisation switched it on and the person chose it, and never while they object", async () => {
    const owner = await adult();
    // The organisation's switch is off: the person can't choose it.
    expect((await call(owner, "GET", "/v1/companion/languages")).json().evidence).toEqual({
      available: false,
      recording: false,
      blocked: "organisation",
    });
    await call(owner, "PUT", "/v1/admin/ai-functions", {
      functions: { evidence: true },
      evidenceDocumented: DOCUMENTED,
    });
    expect((await call(owner, "GET", "/v1/companion/languages")).json().evidence).toEqual({
      available: true,
      recording: false,
      blocked: null,
    });

    // On for the organisation, off for the person (the default): a summary only, nothing recorded.
    const first = await call(owner, "POST", `/v1/companion/sessions/${(await practised(owner)).id}/learned`, {});
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json()).toMatchObject({ summary: expect.any(String), evidence: null });
    expect(await evidenceRows(owner)).toBe(0);

    // Only the person switches it on, in a session of their own; an access token may switch it off.
    expect(
      (await call(viaToken(owner), "PUT", "/v1/companion/language-evidence", { recording: true })).statusCode,
    ).toBe(403);
    expect((await call(owner, "PUT", "/v1/companion/language-evidence", { recording: true })).json()).toEqual({
      available: true,
      recording: true,
      blocked: null,
    } satisfies MyLanguagesView["evidence"]);
    const second = await call(owner, "POST", `/v1/companion/sessions/${(await practised(owner)).id}/learned`, {});
    expect(second.json().evidence).toEqual(expect.arrayContaining([expect.objectContaining({ skill: "speaking" })]));
    const recorded = await evidenceRows(owner);
    expect(recorded).toBeGreaterThan(0);

    // An objection to profiling stops it, whatever the person's own switch says.
    await call(owner, "PUT", "/v1/me/rights/profiling", { objected: true });
    expect((await call(owner, "GET", "/v1/companion/languages")).json().evidence).toEqual({
      available: false,
      recording: true,
      blocked: "rights",
    });
    const third = await call(owner, "POST", `/v1/companion/sessions/${(await practised(owner)).id}/learned`, {});
    expect(third.json().evidence).toBeNull();
    expect(await evidenceRows(owner)).toBe(recorded);
    await call(owner, "PUT", "/v1/me/rights/profiling", { objected: false });

    expect(
      (await call(viaToken(owner), "PUT", "/v1/companion/language-evidence", { recording: false })).json(),
    ).toMatchObject({ recording: false });
  });

  it("lets a free learner choose evidence themselves: available, off until they switch it on", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    await offerAiToLearners(ctx.app, owner);
    const learner = await catalogLearner(ctx, owner.slug);
    await call(learner, "PUT", "/v1/me/age", { ageGroup: "18_plus" });
    // The organisation's switch doesn't apply to the platform's own learners (ADR 0291 § 3).
    expect((await call(learner, "GET", "/v1/companion/languages")).json().evidence).toEqual({
      available: true,
      recording: false,
      blocked: null,
    });
  });

  it("runs a placement only on the person's own start in the portal, never through an access token", async () => {
    const owner = await adult();
    await call(owner, "POST", "/v1/companion/languages", { language: "fr" });
    const conversation = (await call(owner, "POST", "/v1/mentor/conversations", {})).json().conversation as {
      id: string;
    };
    const token = viaToken(owner);
    const language = await call(token, "POST", "/v1/companion/languages/fr/placement", {
      conversationId: conversation.id,
    });
    expect([language.statusCode, language.json().error]).toEqual([403, "placement_in_portal"]);
    const wish = await call(token, "POST", "/v1/companion/wishes/00000000-0000-4000-8000-000000000000/placement", {});
    expect(wish.statusCode).toBe(403);
    const answers = await call(token, "POST", "/v1/companion/placements/00000000-0000-4000-8000-000000000000/answers", {
      answers: {},
    });
    expect([answers.statusCode, answers.json().error]).toEqual([403, "placement_in_portal"]);
    // In the person's own session the same request gets as far as the wish (none here).
    expect(
      (await call(owner, "POST", "/v1/companion/wishes/00000000-0000-4000-8000-000000000000/placement", {})).statusCode,
    ).toBe(404);
  });
});
