import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  LEARNING_APP_CLIENT_ID,
  type AuthResponse,
  type MyVoiceNoticeView,
  type QuizQuestion,
} from "@academy/contracts";
import { audit, verifyChain } from "../src/compliance/audit.js";
import { actingThrough, runThrough, trackThrough } from "../src/compliance/through.js";
import { withTenant } from "../src/db/client.js";
import { noticeVersion, vendorFacts } from "../src/modules/voice/notice.js";
import {
  addUser,
  authHeaders,
  bearer,
  createTestApp,
  draftCourse,
  pairLearningApp,
  signup,
  type TestContext,
} from "./helpers.js";

/**
 * The learning app (ADR 0435): the notice before the microphone with versions and limits, and the device and app in the activity log. Graded work needs no extra
 * confirmation: the person signed in is the person who hands it in.
 */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (method: "GET" | "POST" | "DELETE", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
const viaApp = async (
  method: "GET" | "POST" | "DELETE",
  url: string,
  token: string,
  payload?: object,
  headers: Record<string, string> = {},
) =>
  ctx.app.inject({
    method,
    url,
    headers: { ...(await authHeaders(token, method, url)), ...headers },
    ...(payload ? { payload } : {}),
  });

const device = async (user: AuthResponse, scope: string) =>
  pairLearningApp(ctx.app, ctx.config.cell.apiUrl, user, scope);

const question: QuizQuestion = {
  id: "q",
  prompt: "Yes?",
  options: [
    { id: "yes", text: "Yes" },
    { id: "no", text: "No" },
  ],
  correctOptionIds: ["yes"],
  explanation: "",
};

describe("the notice before the microphone", () => {
  it("answers the app with its versions and the limits of speaking, behind the voice scope", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const voice = (await device(learner, "learn:read voice")).access_token;
    const res = await viaApp("GET", "/v1/me/voice-notice", voice);
    expect(res.statusCode, res.body).toBe(200);
    const view = res.json() as MyVoiceNoticeView;
    expect(view.whose).toMatch(/^(organisation|platform)$/);
    expect(view.noticeVersion).toMatch(/^[0-9a-f]{16}$/);
    expect(view.limits).toMatchObject({
      dictationMinBytes: 1000,
      dictationMaxBytes: 4 * 1024 * 1024,
      dictationMaxSeconds: 110,
      dictationsPerMinute: 30,
      realtimeMaxSeconds: 900,
      readAloudMaxChars: 4000,
    });
    expect(view.limits.minutes).toHaveProperty("used");

    const reading = (await device(learner, "learn:read")).access_token;
    expect((await viaApp("GET", "/v1/me/voice-notice", reading)).json().error).toBe("insufficient_scope");
  });

  it("describes the platform's vendors from the provider register, and a new version once the register changes", async () => {
    const sql = ctx.services.sql;
    await sql`delete from platform_providers where name = 'OpenAI' and area = 'ai_language'`;
    await sql`insert into platform_providers (name, legal_name, country, area, transfer, retention_days, no_training, privacy_url)
              values ('OpenAI', 'OpenAI Ireland Ltd', 'US', 'ai_language', 'dpf_scc', 30, true, 'https://openai.com/policies/privacy-policy')`;
    const [facts] = await vendorFacts(sql, "platform", ["openai"]);
    expect(facts).toMatchObject({
      key: "openai",
      name: "OpenAI",
      country: "US",
      transfer: "dpf_scc",
      retentionDays: 30,
      noTraining: true,
      privacyUrl: "https://openai.com/policies/privacy-policy",
    });
    // On an organisation's own AI its own privacy notice applies: the portal names the vendor only.
    const [own] = await vendorFacts(sql, "organisation", ["openai"]);
    expect(own).toMatchObject({ name: "OpenAI", country: null, privacyUrl: null });
    const [compatible] = await vendorFacts(sql, "platform", ["compatible"]);
    expect(compatible!.name).toBeNull();

    const before = noticeVersion("platform", facts!);
    await sql`update platform_providers set retention_days = 0 where name = 'OpenAI' and area = 'ai_language'`;
    const [changed] = await vendorFacts(sql, "platform", ["openai"]);
    expect(noticeVersion("platform", changed!)).not.toBe(before);
    expect(noticeVersion("organisation", changed!)).not.toBe(noticeVersion("platform", changed!));
    await sql`delete from platform_providers where name = 'OpenAI' and area = 'ai_language'`;
  });

  it("keeps the version a person saw with the notice, and the app may record it", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const seen = (
      await call("POST", "/v1/me/privacy-choices/voice-notice", learner.token, { vendors: ["openai", "liveavatar"] })
    ).json();
    expect(Object.keys(seen.voiceNoticeVersions).sort()).toEqual(["liveavatar", "openai"]);
    expect(seen.voiceNoticeVersions.openai).toMatch(/^[0-9a-f]{16}$/);

    const app = (await device(learner, "learn:read learn:write")).access_token;
    const fromApp = await viaApp("POST", "/v1/me/privacy-choices/voice-notice", app, { vendors: ["mistral"] });
    expect(fromApp.statusCode, fromApp.body).toBe(200);
    expect(fromApp.json().voiceNoticeVersions.mistral).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("the device and app in the activity log", () => {
  it("gives every route handler what its token acts through", async () => {
    const app = Fastify();
    trackThrough(app);
    app.get(
      "/t",
      { preHandler: async (req) => void ((req as { user?: object }).user = { dev: "device-1", oc: "client-1" }) },
      async () => actingThrough() ?? null,
    );
    app.get("/plain", async () => actingThrough() ?? null);
    expect((await app.inject({ method: "GET", url: "/t" })).json()).toEqual({ device: "device-1", client: "client-1" });
    expect((await app.inject({ method: "GET", url: "/plain" })).json()).toEqual({});
    await app.close();
  });

  it("writes them into each entry, keeps the chain whole and shows the app's name to the administrators", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    await withTenant(ctx.services.sql, { tenantId }, (tx) =>
      runThrough({ device: "7d0f6a5e-55bc-4bd8-9a39-0b1b8d1a1d11", client: LEARNING_APP_CLIENT_ID }, () =>
        audit(tx, { tenantId, actorId: owner.user.id, action: "test.through", details: { note: 1 } }),
      ),
    );
    // The writer's own details stay; device and client come beside them, never over them.
    await withTenant(ctx.services.sql, { tenantId }, (tx) =>
      runThrough({ client: "someone" }, () =>
        audit(tx, { tenantId, actorId: owner.user.id, action: "test.own", details: { client: "mine" } }),
      ),
    );
    const entries = (await call("GET", "/v1/admin/audit", owner.token)).json().entries as {
      action: string;
      details: Record<string, unknown>;
      through: unknown;
    }[];
    const through = entries.find((e) => e.action === "test.through")!;
    expect(through.details).toMatchObject({
      note: 1,
      device: "7d0f6a5e-55bc-4bd8-9a39-0b1b8d1a1d11",
      client: LEARNING_APP_CLIENT_ID,
    });
    expect(through.through).toEqual({ client: "Learning Companion", device: true });
    expect(entries.find((e) => e.action === "test.own")!.details.client).toBe("mine");
    // The portal's own session acts through nothing.
    expect(
      entries.find((e) => e.action === "tenant.created" || e.action === "tenant_created")?.through ?? null,
    ).toBeNull();
    expect((await call("GET", "/v1/admin/audit/verify", owner.token)).json().verification.valid).toBe(true);
    expect(await withTenant(ctx.services.sql, { tenantId }, (tx) => verifyChain(tx, tenantId))).toMatchObject({
      valid: true,
    });
  });
});

describe("graded work from the learning app", () => {
  async function quizCourse(content: object) {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const { course, module } = await draftCourse(ctx.app, owner.token, "Exam");
    const created = await call("POST", `/v1/modules/${module.id}/learning-objects`, owner.token, {
      type: "quiz",
      title: "Final exam",
      durationSeconds: 300,
      skillTags: [],
      content,
    });
    expect(created.statusCode, created.body).toBe(201);
    await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
    return { owner, learner, quizId: created.json().learningObject.id as string };
  }

  it("hands a quiz with exam rules in from the app like in the web app, without any confirmation", async () => {
    const { learner, quizId } = await quizCourse({ questions: [question], maxAttempts: 5, timeLimitSeconds: null });
    const app = (await device(learner, "learn:read learn:write")).access_token;
    const done = await viaApp("POST", `/v1/learning-objects/${quizId}/attempts`, app, { answers: { q: ["yes"] } });
    expect(done.statusCode, done.body).toBe(201);
    expect(done.json()).toMatchObject({ passed: true });
    // The former confirmation routes are gone.
    expect(
      (await viaApp("POST", "/v1/me/confirmations", app, { action: "quiz_attempt", target: quizId })).statusCode,
    ).toBe(404);
  });
});
