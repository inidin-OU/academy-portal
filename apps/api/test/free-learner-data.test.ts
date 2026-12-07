import type { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import {
  addUser,
  bearer,
  catalogLearner,
  createTestApp,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";
import { buildExport } from "../src/modules/organisation/export.js";
import { unzipStored } from "../src/interop/zip.js";
import { PLATFORM_ACCOUNT } from "../src/compliance/privacy.js";

/**
 * What an organisation sees of a free learner (ADR 0313): the platform account's sign-in, the
 * learner profile and the AI use on the platform's models stay the platform's; the course
 * evaluation reaches the organisation without any link to a person. Its own accounts as before.
 */
let ctx: TestContext;
let owner: AuthResponse & { slug: string };
let member: AuthResponse;
let free: AuthResponse;
let tenantId: string;

const call = (u: AuthResponse, method: "GET" | "POST" | "PATCH", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

async function readAll(body: Readable): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const chunk of body) parts.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
  return Buffer.concat(parts);
}
/** The organisation's export, its tables by name, each as rows. */
async function organisationExport(): Promise<Map<string, Record<string, unknown>[]>> {
  const sql = ctx.services.sql;
  const [job] = await sql<
    { id: string }[]
  >`insert into organisation_exports (tenant_id, requested_by) values (${tenantId}, ${owner.user.id}) returning id`;
  const built = await buildExport({ sql, store: ctx.services.store, keyring: ctx.services.keyring }, tenantId, job!.id);
  // Built here directly: the job mustn't stay pending, or the export sweep of other test files takes it first.
  await sql`delete from organisation_exports where id = ${job!.id}`;
  const files = unzipStored(await readAll((await ctx.services.store.get(built.key))!));
  const tables = new Map<string, Record<string, unknown>[]>();
  for (const [name, data] of files) {
    const m = /^tables\/(.+)\.jsonl$/.exec(name);
    if (m)
      tables.set(
        m[1]!,
        data
          .toString()
          .trim()
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l) as Record<string, unknown>),
      );
  }
  return tables;
}

beforeAll(async () => {
  ctx = await createTestApp();
  owner = await signup(ctx.app);
  await publishOrganisation(ctx.app, owner);
  tenantId = owner.user.tenantId;
  member = await addUser(ctx.app, owner, "student");
  free = await catalogLearner(ctx, owner.slug);
  // What both told the AI learning companion about themselves.
  for (const u of [member, free]) {
    const res = await call(u, "PATCH", "/v1/me", {
      level: "beginner",
      interests: `interests-${u.user.id.slice(0, 6)}`,
      background: "nurse",
    });
    expect(res.statusCode, res.body).toBe(200);
  }
}, 120_000);
afterAll(async () => {
  await ctx.close();
});

describe("the administrator's export of a person (ADR 0313)", () => {
  it("leaves a free learner's sign-in and learner profile to the platform account", async () => {
    const res = await call(owner, "GET", `/v1/admin/users/${free.user.id}/export`);
    expect(res.statusCode, res.body).toBe(200);
    const data = res.json();
    expect(data.signIn).toEqual({ account: PLATFORM_ACCOUNT, accessTokens: [] });
    expect(data.learnerProfile).toBe(PLATFORM_ACCOUNT);
    expect(res.body).not.toContain(`interests-${free.user.id.slice(0, 6)}`);
    expect(res.body).not.toContain("hasPassword");
  });

  it("keeps an own account's as before", async () => {
    const data = (await call(owner, "GET", `/v1/admin/users/${member.user.id}/export`)).json();
    expect(data.signIn).toMatchObject({ hasPassword: false, passkeys: [], accessTokens: [] });
    expect(data.learnerProfile).toMatchObject({
      level: "beginner",
      interests: `interests-${member.user.id.slice(0, 6)}`,
    });
  });

  it("gives the free learner their own export in full", async () => {
    const data = (await call(free, "GET", "/v1/me/export")).json();
    // The profile is kept with the companion, the platform's (ADR 0352): in the export's platform part.
    expect(data.platformCompanion.learnerProfile).toMatchObject({
      level: "beginner",
      interests: `interests-${free.user.id.slice(0, 6)}`,
    });
    expect(data.learnerProfile).toBeNull();
    expect(data.signIn).toHaveProperty("hasPassword", true);
  });
});

describe("the organisation's export and figures (ADR 0313)", () => {
  it("has no free learner's learner profile, an own account's as before", async () => {
    const rows = (await organisationExport()).get("learner_profiles") ?? [];
    expect(rows.map((r) => r.userId)).toEqual([member.user.id]);
  });

  it("records who served an AI call and keeps the platform's calls of free learners out", async () => {
    const sql = ctx.services.sql;
    const usage = { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 };
    const record = (userId: string, feature: string, provider: string) =>
      ctx.services.ai.record({
        tenantId,
        userId,
        feature,
        provider,
        model: "fake",
        usage,
        latencyMs: 1,
        stopReason: null,
      });
    // The free learner's companion on the platform's models; the member's on the organisation's.
    await record(free.user.id, "companion_memory", "platform:fake");
    await record(member.user.id, "mentor", "fake");
    const marked = await sql<{ userId: string; servedByPlatform: boolean | null }[]>`
      select user_id, served_by_platform from ai_usage where tenant_id = ${tenantId} order by id`;
    expect(marked).toEqual([
      { userId: free.user.id, servedByPlatform: true },
      { userId: member.user.id, servedByPlatform: false },
    ]);
    // Rows from before the marker: the member's stay the organisation's, the free learner's go.
    await sql`insert into ai_usage (tenant_id, user_id, feature, provider, model, input_tokens) values
      (${tenantId}, ${free.user.id}, 'practice', 'fake', 'old', 7), (${tenantId}, ${member.user.id}, 'practice', 'fake', 'old', 7),
      (${tenantId}, null, 'knowledge_analysis', 'fake', 'old', 7)`;

    const rows = (await organisationExport()).get("ai_usage") ?? [];
    expect(rows.map((r) => `${r.userId}:${r.feature}`).sort()).toEqual(
      [`${member.user.id}:mentor`, `${member.user.id}:practice`, "null:knowledge_analysis"].sort(),
    );
    expect(rows.some((r) => r.userId === free.user.id)).toBe(false);

    // The usage overview counts the organisation's own use only.
    const overview = (await call(owner, "GET", "/v1/analytics/overview")).json().overview;
    const features = (overview.ai.byFeature as { feature: string; requests: number }[])
      .map((f) => `${f.feature}:${f.requests}`)
      .sort();
    expect(features).toEqual(["knowledge_analysis:1", "mentor:1", "practice:1"]);
    expect(overview.ai.requests30d).toBe(3);
  });
});

describe("the course evaluation in the organisation's export (ADR 0056, 0313)", () => {
  it("has counts per round and the answers without anyone, only where the results page shows them", async () => {
    const sql = ctx.services.sql;
    const [form] = await sql<
      { id: string }[]
    >`insert into evaluation_forms (tenant_id, created_by) values (${tenantId}, ${owner.user.id}) returning id`;
    const questions = [
      { id: "stars", kind: "scale", prompt: "How good?" },
      { id: "liked", kind: "text", prompt: "What did you like?" },
      { id: "rare", kind: "text", prompt: "Anything else?" },
    ];
    const [version] = await sql<
      { id: string }[]
    >`insert into evaluation_form_versions (tenant_id, form_id, version, title, questions)
      values (${tenantId}, ${form!.id}, 1, 'Feedback', ${sql.json(questions)}) returning id`;
    const [session] = await sql<
      { id: string }[]
    >`insert into live_sessions (tenant_id, host_id, title, scheduled_start, status)
      values (${tenantId}, ${owner.user.id}, 'Evening', now(), 'ended') returning id`;
    const round = async (closed: boolean) =>
      (
        await sql<
          { id: string }[]
        >`insert into evaluation_campaigns (tenant_id, form_version_id, session_id, min_responses, closed_at)
      values (${tenantId}, ${version!.id}, ${session!.id}, 5, ${closed ? new Date() : null}) returning id`
      )[0]!.id;
    const people = [member, free, ...(await Promise.all([1, 2, 3, 4].map(() => addUser(ctx.app, owner, "student"))))];
    const answer = async (campaign: string, who: AuthResponse[], text: (i: number) => Record<string, unknown>) => {
      for (const [i, u] of who.entries()) {
        await sql`insert into evaluation_invitations (tenant_id, campaign_id, user_id, submitted) values (${tenantId}, ${campaign}, ${u.user.id}, true)`;
        await sql`insert into evaluation_responses (tenant_id, campaign_id, answers) values (${tenantId}, ${campaign}, ${sql.json(text(i) as never)})`;
      }
    };
    // A closed round with five answers, of which two wrote something under "Anything else?".
    const big = await round(true);
    await answer(big, people.slice(0, 5), (i) => ({
      stars: 5 - (i % 2),
      liked: `liked-${i}`,
      rare: i < 2 ? `rare-${i}` : "",
    }));
    await sql`insert into evaluation_invitations (tenant_id, campaign_id, user_id) values (${tenantId}, ${big}, ${people[5]!.user.id})`;
    // A closed round with two answers, and an open one with five.
    const small = await round(true);
    await answer(small, [member, free], (i) => ({ stars: 1, liked: `small-${i}`, rare: "" }));
    const open = await round(false);
    await answer(open, people.slice(0, 5), (i) => ({ stars: 3, liked: `open-${i}`, rare: "" }));

    const tables = await organisationExport();
    expect(tables.has("evaluation_invitations")).toBe(false);
    const participation = tables.get("evaluation_participation")!;
    expect(participation).toEqual([
      { campaignId: big, invited: 6, submitted: 5 },
      { campaignId: small, invited: 2, submitted: 2 },
      { campaignId: open, invited: 5, submitted: 5 },
    ]);
    const responses = tables.get("evaluation_responses")!;
    // Only the big round's, without an id, a person or the stored order; "Anything else?" had too few texts.
    expect(responses).toHaveLength(5);
    expect(responses.every((r) => r.campaignId === big && Object.keys(r).sort().join() === "answers,campaignId")).toBe(
      true,
    );
    expect(responses.map((r) => (r.answers as Record<string, unknown>).liked).sort()).toEqual([
      "liked-0",
      "liked-1",
      "liked-2",
      "liked-3",
      "liked-4",
    ]);
    expect(responses.every((r) => !("rare" in (r.answers as object)))).toBe(true);
    const whole = JSON.stringify([...tables.values()]);
    for (const hidden of ["rare-0", "small-0", "open-0"]) expect(whole).not.toContain(hidden);
  });
});
