import { createPublicAiTestApp } from "./public-fixtures.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformAiDayKey } from "../src/auth/premium.js";
import { localDay } from "../src/time/calendar.js";
import { zoneOfPerson } from "../src/time/zones.js";
import type { AuthResponse } from "@academy/contracts";
import {
  addUser,
  bearer,
  catalogLearner,
  platformAccountSession,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";
import { setLearnerPolicy } from "../src/policy/learner.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createPublicAiTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (
  who: { token: string },
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  payload?: object,
) => ctx.app.inject({ method, url, headers: bearer(who.token), ...(payload ? { payload } : {}) });
const features = async (who: AuthResponse) => (await call(who, "GET", "/v1/me/features")).json();

async function converse(who: AuthResponse, text: string) {
  const created = await call(who, "POST", "/v1/mentor/conversations", {});
  expect(created.statusCode, created.body).toBe(201);
  const id = created.json().conversation.id as string;
  const res = await call(who, "POST", `/v1/mentor/conversations/${id}/messages`, { text });
  expect(res.statusCode, res.body).toBe(200);
  expect(res.body).toContain('"type":"done"');
  return id;
}

describe("the AI learning companion for free learners (ADR 0095, 0109)", () => {
  it("is on for a platform account without an organisation, on the platform's AI", async () => {
    const free = await platformAccountSession(ctx);
    expect(free.kind).toBe("account");
    expect(await features(free)).toMatchObject({
      aiCompanion: true,
      platformAi: true,
      practice: false,
      companionOrganisationAi: false,
      askKnowledge: false,
      knowledgeSources: false,
    });

    const id = await converse(free, "How do I start with Kubernetes?");
    const listed = (await call(free, "GET", "/v1/mentor/conversations")).json().conversations as { id: string }[];
    expect(listed.map((c) => c.id)).toContain(id);
    const read = (await call(free, "GET", `/v1/mentor/conversations/${id}`)).json().conversation;
    expect(read.messages.map((m: { role: string }) => m.role)).toEqual(["user", "assistant"]);
    // What it keeps is the person's: memory, notices and the path answer in the account session too.
    expect((await call(free, "GET", "/v1/companion/memory")).statusCode).toBe(200);
    expect((await call(free, "GET", "/v1/companion/notices")).statusCode).toBe(200);
    expect((await call(free, "GET", "/v1/companion/path")).statusCode).toBe(200);
    expect((await call(free, "GET", "/v1/companion/languages")).statusCode).toBe(200);

    // The platform's AI served it, under the person's own learner record in the personal academy.
    const [usage] = await ctx.services.sql<{ provider: string; platform: boolean | null; academy: boolean }[]>`
      select u.provider, u.served_by_platform as platform, exists (select 1 from personal_academies p where p.tenant_id = u.tenant_id) as academy
      from ai_usage u join users x on x.id = u.user_id where x.account_id = ${free.user.id} and u.feature = 'mentor'
    `;
    expect(usage).toMatchObject({ platform: true, academy: true });
    expect(usage!.provider.startsWith("platform:")).toBe(true);

    // Another free learner, with a record in the same place, doesn't see it.
    const other = await platformAccountSession(ctx);
    expect((await call(other, "GET", `/v1/mentor/conversations/${id}`)).statusCode).toBe(404);
    expect(
      ((await call(other, "GET", "/v1/mentor/conversations")).json().conversations as { id: string }[]).map(
        (c) => c.id,
      ),
    ).not.toContain(id);
  });

  it("keeps the account's sign-in as it was: the companion's record is no organisation to enter", async () => {
    const free = await platformAccountSession(ctx);
    await converse(free, "What should I learn first?");
    const [record] = await ctx.services.sql<
      { external: boolean; roles: string[] }[]
    >`select external, roles from users where account_id = ${free.user.id}`;
    expect(record).toMatchObject({ external: true, roles: ["student"] });
    expect((await call(free, "GET", "/v1/me/organisations")).json().organisations).toEqual([]);
    const [{ email }] = (await ctx.services.sql<
      { email: string }[]
    >`select email from accounts where id = ${free.user.id}`) as unknown as [{ email: string }];
    const again = await platformAccountSession(ctx, { email });
    expect(again.kind).toBe("account");
  });

  it("is on for an external learner in an organisation's course, on the platform's AI", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const learner = await catalogLearner(ctx, owner.slug);
    expect(learner.kind).toBe("learner");
    expect(await features(learner)).toMatchObject({
      aiCompanion: true,
      platformAi: true,
      companionOrganisationAi: false,
    });
    await converse(learner, "Explain pods in a sentence");
    // On the platform's budget, for their one companion record (ADR 0352), not under the organisation.
    const [usage] = await ctx.services.sql<{ platform: boolean | null; academy: boolean }[]>`
      select u.served_by_platform as platform, exists (select 1 from personal_academies p where p.tenant_id = u.tenant_id) as academy
      from ai_usage u join users x on x.id = u.user_id where x.account_id = (select account_id from users where id = ${learner.user.id}) and u.feature = 'mentor'`;
    expect(usage).toMatchObject({ platform: true, academy: true });
  });

  it("counts the platform's daily limit per account", async () => {
    const free = await platformAccountSession(ctx);
    const id = (await call(free, "POST", "/v1/mentor/conversations", {})).json().conversation.id as string;
    // The person's counter today and tomorrow: a test running over their midnight still finds it used up (ADR 0518).
    const zone = await zoneOfPerson(ctx.services.sql, free.user.id);
    for (const at of [new Date(), new Date(Date.now() + 86_400_000)])
      await ctx.services.redis.set(platformAiDayKey(free.user.id, localDay(zone, at)), "100000", "EX", 600);
    const res = await call(free, "POST", `/v1/mentor/conversations/${id}/messages`, { text: "One more?" });
    expect(res.statusCode).toBe(429);
    expect(res.json().error).toBe("premium_limit");
  });

  it("doesn't use up the personal academy's budget: what the platform's AI served counts under its own limits", async () => {
    const free = await platformAccountSession(ctx);
    const id = (await call(free, "POST", "/v1/mentor/conversations", {})).json().conversation.id as string;
    const [academy] = await ctx.services.sql<{ tenantId: string }[]>`select tenant_id from personal_academies`;
    const [record] = await ctx.services.sql<{ id: string }[]>`select id from users where account_id = ${free.user.id}`;
    await ctx.services.sql`update tenants set ai_daily_token_budget = 10 where id = ${academy!.tenantId}`;
    try {
      // Another free learner's turns today, far over that budget.
      await ctx.services.sql`
        insert into ai_usage (tenant_id, user_id, feature, provider, model, input_tokens, output_tokens, served_by_platform)
        values (${academy!.tenantId}, ${record!.id}, 'mentor', 'platform:mistral', 'test', 5000, 5000, true)
      `;
      const res = await call(free, "POST", `/v1/mentor/conversations/${id}/messages`, { text: "Still there?" });
      expect(res.statusCode, res.body).toBe(200);
    } finally {
      await ctx.services.sql`update tenants set ai_daily_token_budget = null where id = ${academy!.tenantId}`;
    }
  });

  it("stays closed while the person restricts the AI on their data, and for a learner under 18", async () => {
    const restricted = await platformAccountSession(ctx);
    const set = await call(restricted, "PUT", "/v1/me/rights/restriction", { restricted: true, ground: "accuracy" });
    expect(set.statusCode, set.body).toBe(200);
    expect(await features(restricted)).toMatchObject({
      aiCompanion: false,
      processingRestricted: true,
      companionNotSetUp: false,
    });
    const refused = await call(restricted, "POST", "/v1/mentor/conversations", {});
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error).toBe("processing_restricted");

    // The platform is for adults (ADR 0216): a free learner who says they are 16 gets no answer.
    setLearnerPolicy(true);
    try {
      const young = await platformAccountSession(ctx);
      await ctx.services
        .sql`insert into account_age_status (account_id, self_group) values (${young.user.id}, '16_17')`;
      const id = (await call(young, "POST", "/v1/mentor/conversations", {})).json().conversation?.id as
        string | undefined;
      const answer = id
        ? await call(young, "POST", `/v1/mentor/conversations/${id}/messages`, { text: "Hi" })
        : await call(young, "POST", "/v1/mentor/conversations", {});
      expect(answer.statusCode).toBe(403);
      expect(answer.json().error).toBe("minor_not_enabled");
    } finally {
      setLearnerPolicy(false);
    }
  });

  it("leaves an organisation's own members to its switch", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    expect((await features(student)).aiCompanion).toBe(false);
    expect((await call(student, "POST", "/v1/mentor/conversations", {})).json().error).toBe("ai_not_enabled");
  });
});
