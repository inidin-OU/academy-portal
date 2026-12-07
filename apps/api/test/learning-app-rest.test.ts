import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { scopeOfRequest } from "../src/modules/mcp/scopes.js";
import { APP_API_PER_MINUTE, APP_MEDIA_PER_MINUTE } from "../src/app.js";
import {
  addUser,
  authHeaders,
  bearer,
  createTestApp,
  pairLearningApp,
  platformAccountSession,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";
import { clientAddress } from "./client-address.js";

// Its own address for registering agents: the limit per address is not shared with other files.
const ADDRESS = clientAddress(import.meta.url);

/** The learning app on the REST API, and the scope "voice" (ADR 0344). */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const AGENT_REDIRECT = "https://agent.example/callback";

async function connect(session: AuthResponse, clientId: string, redirect: string, scope?: string) {
  const verifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256").update(verifier).digest("base64url");
  const res = await ctx.app.inject({
    method: "POST",
    url: "/v1/oauth/authorize",
    headers: bearer(session.token),
    payload: { clientId, redirectUri: redirect, codeChallenge, allow: true, ...(scope ? { scope } : {}) },
  });
  expect(res.statusCode).toBe(200);
  const code = new URL(res.json().redirect).searchParams.get("code")!;
  const tokens = await ctx.app.inject({
    method: "POST",
    url: "/v1/oauth/token",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    payload: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: clientId,
      redirect_uri: redirect,
      code_verifier: verifier,
    }).toString(),
  });
  expect(tokens.statusCode).toBe(200);
  return tokens.json() as { access_token: string; refresh_token: string; scope: string };
}

const get = async (url: string, token: string) =>
  ctx.app.inject({ method: "GET", url, headers: await authHeaders(token, "GET", url) });

describe("which scope the app's own routes need", () => {
  it("puts speaking and listening under voice and the companion's streamed answers under learning", () => {
    expect(scopeOfRequest("POST", "/v1/me/voice/realtime-recognition")).toBe("voice");
    expect(scopeOfRequest("POST", "/v1/me/read-aloud")).toBe("voice");
    expect(scopeOfRequest("POST", "/v1/me/dictation")).toBe("voice");
    expect(scopeOfRequest("POST", "/v1/mentor/conversations/:id/voice-agent")).toBe("voice");
    expect(scopeOfRequest("POST", "/v1/mentor/conversations/:id/messages")).toBe("learn:write");
    // The person's own rights stay in the portal.
    // The person's own rights are theirs in the app too (ADR 0379); deleting the account is not.
    expect(scopeOfRequest("POST", "/v1/me/data-request")).toBe("learn:write");
    expect(scopeOfRequest("PUT", "/v1/me/privacy-choices/embeds/:provider")).toBe("learn:write");
    expect(scopeOfRequest("DELETE", "/v1/me/account")).toBe("mcp");
  });
});

describe("the learning app on the REST API", () => {
  it("files a notice under the Digital Services Act from the person's own app, with their own statement of good faith (ADR 0354, 0379)", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const app = await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, student, "learn:read learn:write");
    const notice = await ctx.app.inject({
      method: "POST",
      url: "/v1/content-notices",
      headers: await authHeaders(app.access_token, "POST", "/v1/content-notices"),
      payload: {
        kind: "course",
        id: owner.user.tenantId,
        ground: "terms",
        category: "terms_inappropriate",
        explanation: "Not fit for the course.",
        goodFaith: true,
      },
    });
    // Past the person's check; then no such course.
    expect(notice.statusCode, notice.body).toBe(404);
    const post = await ctx.app.inject({
      method: "POST",
      url: `/v1/community/posts/${owner.user.tenantId}/report`,
      headers: await authHeaders(app.access_token, "POST", `/v1/community/posts/${owner.user.tenantId}/report`),
      payload: { reason: "This post is spam, clearly.", ground: "terms", category: "terms_spam", goodFaith: true },
    });
    expect(post.json().error, post.body).not.toBe("notice_needs_person");
    // Signed in in the portal it passes this check (and then finds no such course).
    const self = await ctx.app.inject({
      method: "POST",
      url: "/v1/content-notices",
      headers: bearer(student.token),
      payload: {
        kind: "course",
        id: owner.user.tenantId,
        ground: "terms",
        category: "terms_inappropriate",
        explanation: "Not fit for the course.",
        goodFaith: true,
      },
    });
    expect(self.statusCode).toBe(404);
  });

  it("lets the app's token call learners' routes directly, within its scopes", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const app = await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, student, "learn:read voice");
    expect(app.scope).toBe("learn:read voice");

    expect((await get("/v1/me/courses", app.access_token)).statusCode).toBe(200);
    expect((await get("/v1/me/read-aloud", app.access_token)).statusCode).toBe(200);
    expect((await get("/v1/me/dictation", app.access_token)).statusCode).toBe(200);

    // Not allowed here, or never for the app: other scopes, the person's rights, administration.
    const note = await ctx.app.inject({
      method: "POST",
      url: "/v1/notes",
      headers: await authHeaders(app.access_token, "POST", "/v1/notes"),
      payload: {},
    });
    expect(note.statusCode).toBe(403);
    expect(note.json().error).toBe("insufficient_scope");
    expect((await get("/v1/inbox", app.access_token)).statusCode).toBe(403);
    expect(
      (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/me/data-request",
          headers: await authHeaders(app.access_token, "POST", "/v1/me/data-request"),
          payload: { kind: "access" },
        })
      ).json().error,
    ).toBe("insufficient_scope");
    expect((await get("/v1/admin/organisation", app.access_token)).statusCode).toBe(403);
    expect((await get("/v1/me/agents", app.access_token)).statusCode).toBe(403);
  });

  it("works for free learners too, and stops at once when disconnected", async () => {
    const learner = await platformAccountSession(ctx);
    const app = await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, learner);
    // Pairing grants the learner scopes, never purchase: buying stays in the portal (ADR 0379, 0387).
    expect(app.scope).toBe("learn:read learn:write messages voice");
    expect((await get("/v1/me/read-aloud", app.access_token)).statusCode).toBe(200);
    expect(
      (
        await ctx.app.inject({
          method: "DELETE",
          url: `/v1/me/devices/${app.device_id}`,
          headers: bearer(learner.token),
        })
      ).statusCode,
    ).toBe(200);
    expect((await get("/v1/me/read-aloud", app.access_token)).statusCode).toBe(401);
  });

  it("keeps agents and personal tokens on MCP", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const reg = await ctx.app.inject({
      method: "POST",
      url: "/v1/oauth/register",
      remoteAddress: ADDRESS,
      payload: { client_name: "Some agent", redirect_uris: [AGENT_REDIRECT] },
    });
    const agent = await connect(student, reg.json().client_id, AGENT_REDIRECT, "learn:read voice");
    const refused = await get("/v1/me/courses", agent.access_token);
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error).toBe("use_mcp");

    const personal = await ctx.app.inject({
      method: "POST",
      url: "/v1/me/tokens",
      headers: bearer(student.token),
      payload: { name: "Script" },
    });
    expect((await get("/v1/me/courses", personal.json().secret)).json().error).toBe("use_mcp");

    // A made-up token is no session at all.
    expect((await get("/v1/me/courses", `acad_${ctx.config.cell.id}_${"x".repeat(43)}`)).statusCode).toBe(401);
  });
});

describe("pictures, films and files for the learning app (ADR 0337)", () => {
  it("lets the app's token past the media guard with learn:read, and no agent", async () => {
    expect(scopeOfRequest("GET", "/v1/covers/*")).toBe("learn:read");
    expect(scopeOfRequest("GET", "/v1/media/:token/*")).toBe("learn:read");
    expect(scopeOfRequest("GET", "/v1/course-files/:token")).toBe("learn:read");
    expect(scopeOfRequest("GET", "/v1/marketplace/invoices/:id")).toBe("mcp");
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const app = await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, student, "learn:read");
    // Past the guard: an unknown picture is simply not there.
    expect((await get("/v1/covers/none.png", app.access_token)).statusCode).toBe(404);
    const reg = await ctx.app.inject({
      method: "POST",
      url: "/v1/oauth/register",
      remoteAddress: ADDRESS,
      payload: { client_name: "Some agent", redirect_uris: [AGENT_REDIRECT] },
    });
    const agent = await connect(student, reg.json().client_id, AGENT_REDIRECT, "learn:read");
    expect((await get("/v1/covers/none.png", agent.access_token)).json().error).toBe("use_mcp");
    expect((await ctx.app.inject({ method: "GET", url: "/v1/covers/none.png" })).statusCode).toBe(401);
  });

  it("counts media downloads apart from the app's other calls, so a film's segments don't block it (ADR 0357)", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const app = await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, student, "learn:read");
    const redis = ctx.services.redis;
    // An offline copy of a long film: far more segments than the REST limit allows in a minute.
    await redis.set(`rl:app-media:${student.user.id}`, String(APP_API_PER_MINUTE + 5), "EX", 60);
    expect((await get("/v1/me/courses", app.access_token)).statusCode).toBe(200);
    expect((await get("/v1/covers/none.png", app.access_token)).statusCode).toBe(404);
    // The REST limit used up: media still loads, REST calls wait.
    await redis.set(`rl:app-api:${student.user.id}`, String(APP_API_PER_MINUTE), "EX", 60);
    expect((await get("/v1/covers/none.png", app.access_token)).statusCode).toBe(404);
    expect((await get("/v1/me/courses", app.access_token)).statusCode).toBe(429);
    // The media bucket has its own, much larger limit.
    await redis.set(`rl:app-media:${student.user.id}`, String(APP_MEDIA_PER_MINUTE), "EX", 60);
    expect((await get("/v1/covers/none.png", app.access_token)).statusCode).toBe(429);
    expect(APP_MEDIA_PER_MINUTE).toBeGreaterThanOrEqual(APP_API_PER_MINUTE * 10);
  });
});

describe("what else the app reaches", () => {
  it("maps the routes the app was missing", () => {
    expect(scopeOfRequest("GET", "/v1/learning-objects/:id/questions/:questionId/audio")).toBe("voice");
    expect(scopeOfRequest("GET", "/v1/learning-objects/:id/recordings")).toBe("voice");
    expect(scopeOfRequest("GET", "/v1/me/speech-recognition")).toBe("voice");
    expect(scopeOfRequest("GET", "/v1/me/privacy-notice")).toBe("learn:read");
    expect(scopeOfRequest("PUT", "/v1/learning-objects/:id/watch")).toBe("learn:write");
    expect(scopeOfRequest("GET", "/v1/presentation-files/:token/*")).toBe("learn:read");
    expect(scopeOfRequest("GET", "/v1/slide-design-logos/*")).toBe("learn:read");
    expect(scopeOfRequest("GET", "/v1/companion/languages/:language/sessions")).toBe("learn:read");
    expect(scopeOfRequest("POST", "/v1/companion/languages/:language/sessions")).toBe("learn:write");
    expect(scopeOfRequest("PATCH", "/v1/companion/sessions/:id")).toBe("learn:write");
    expect(scopeOfRequest("POST", "/v1/companion/sessions/:id/learned")).toBe("learn:write");
    expect(scopeOfRequest("GET", "/v1/public/courses")).toBe("learn:read");
    expect(scopeOfRequest("GET", "/v1/public/orgs/:slug/courses/:id")).toBe("learn:read");
    expect(scopeOfRequest("GET", "/v1/external-trainings/:id/file")).toBe("learn:read");
    // For agents still not: the placement (ADR 0301), joining; and signing in for nobody.
    expect(scopeOfRequest("POST", "/v1/companion/languages/:language/placement")).toBe("mcp");
    expect(scopeOfRequest("POST", "/v1/public/orgs/:slug/join")).toBe("mcp");
    expect(scopeOfRequest("POST", "/v1/companion/languages/:language/placement", "app")).toBe("learn:write");
    expect(scopeOfRequest("POST", "/v1/public/orgs/:slug/join", "app")).toBe("learn:write");
    expect(scopeOfRequest("GET", "/v1/public/orgs/:slug/sign-in")).toBe("mcp");
  });

  it("lets the person hand in their own evidence in the app, while an agent's tool keeps the administrators' scope", () => {
    expect(scopeOfRequest("POST", "/v1/external-trainings", "app")).toBe("learn:write");
    expect(scopeOfRequest("POST", "/v1/external-trainings", "agent")).toBe("mcp");
    expect(scopeOfRequest("POST", "/v1/external-trainings")).toBe("mcp");
  });

  it("gets past the scope check with the app's token, to the route's own answer", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const app = await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, student, "learn:read learn:write voice");
    const unknown = "00000000-0000-4000-8000-000000000000";
    const call = (method: "GET" | "PUT" | "POST", url: string, payload?: object) =>
      authHeaders(app.access_token, method, url).then((headers) =>
        ctx.app.inject({ method, url, headers, ...(payload ? { payload } : {}) }),
      );
    const notScope = async (method: "GET" | "PUT" | "POST", url: string, payload?: object) => {
      const res = await call(method, url, payload);
      expect(res.json().error, `${method} ${url}: ${res.body}`).not.toBe("insufficient_scope");
      return res;
    };
    expect((await notScope("GET", `/v1/learning-objects/${unknown}/recordings`)).statusCode).not.toBe(403);
    expect((await notScope("GET", `/v1/learning-objects/${unknown}/questions/${unknown}/audio`)).statusCode).not.toBe(
      403,
    );
    expect((await notScope("PUT", `/v1/learning-objects/${unknown}/watch`, { seconds: 10 })).statusCode).not.toBe(403);
    expect((await notScope("GET", "/v1/public/courses")).statusCode).toBe(200);
    expect((await notScope("GET", "/v1/me/privacy-notice")).statusCode).toBe(200);
    expect((await notScope("GET", "/v1/me/speech-recognition")).statusCode).toBe(200);
    await notScope("GET", "/v1/presentation-files/nothing/file.pdf");
    // Its own evidence: past the scope, then the request's own checks.
    expect((await notScope("POST", "/v1/external-trainings", {})).statusCode).not.toBe(403);
    // An administrator's app is a learner's too: no direct entry for someone else.
    const admin = await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, owner, "learn:read learn:write");
    const forOther = await ctx.app.inject({
      method: "POST",
      url: "/v1/external-trainings",
      headers: await authHeaders(admin.access_token, "POST", "/v1/external-trainings"),
      payload: {
        userId: student.user.id,
        title: "First aid",
        provider: "Red Cross",
        completedOn: "2026-10-01",
        passed: true,
      },
    });
    expect(forOther.statusCode, forOther.body).toBe(403);
    // Joining is the person's own act in the app since ADR 0379: past the scope.
    expect((await call("POST", `/v1/public/orgs/${owner.slug}/join`, {})).json().error).not.toBe("insufficient_scope");
  });
});

describe("the person's own rights in the app (ADR 0379)", () => {
  it("files data requests, objects, restricts and makes choices with the app's token; deletion stays in the portal", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const app = await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, student, "learn:read learn:write voice");
    const as = (method: "GET" | "PUT" | "POST" | "DELETE", url: string, payload?: object) =>
      authHeaders(app.access_token, method, url).then((headers) =>
        ctx.app.inject({ method, url, headers, ...(payload ? { payload } : {}) }),
      );

    expect((await as("GET", "/v1/me/rights")).statusCode).toBe(200);
    const objected = await as("PUT", "/v1/me/rights/profiling", { objected: true });
    expect(objected.statusCode, objected.body).toBe(200);
    expect((await as("PUT", "/v1/me/rights/profiling", { objected: false })).statusCode).toBe(200);
    const restricted = await as("PUT", "/v1/me/rights/restriction", { restricted: true, ground: "accuracy" });
    expect(restricted.statusCode, restricted.body).toBe(200);
    expect((await as("PUT", "/v1/me/rights/restriction", { restricted: false })).statusCode).toBe(200);

    const access = await as("POST", "/v1/me/data-request", { kind: "access" });
    expect(access.statusCode, access.body).toBe(201);
    const deletion = await as("POST", "/v1/me/data-request", { kind: "deletion" });
    expect(deletion.statusCode).toBe(403);
    expect(deletion.json().error).toBe("deletion_in_portal");
    expect((await as("DELETE", "/v1/me/account")).statusCode).toBe(403);

    expect((await as("GET", "/v1/me/export")).statusCode).toBe(200);
    expect((await as("GET", "/v1/me/privacy-choices")).statusCode).toBe(200);
    const notice = await as("POST", "/v1/me/sensitive-notice");
    expect(notice.json().error, notice.body).not.toBe("notice_needs_person");
    expect(notice.json().error).not.toBe("insufficient_scope");
  });

  it("never lets an agent's session make them", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    // What the MCP server mints for an agent's tool call: via access_token, scopes, but no app claim.
    const minted = ctx.app.jwt.sign(
      {
        sub: student.user.id,
        tid: student.user.tenantId,
        roles: ["student"],
        name: "x",
        email: student.user.email,
        cid: ctx.config.cell.id,
        via: "access_token",
        scp: ["learn:read", "learn:write"],
      },
      { expiresIn: "5m" },
    );
    const res = await ctx.app.inject({
      method: "PUT",
      url: "/v1/me/rights/profiling",
      headers: bearer(minted),
      payload: { objected: true },
    });
    expect(res.statusCode).toBe(403);
    expect(["consent_needs_person", "insufficient_scope"]).toContain(res.json().error);
    const request = await ctx.app.inject({
      method: "POST",
      url: "/v1/me/data-request",
      headers: bearer(minted),
      payload: { kind: "access" },
    });
    expect(request.statusCode).toBe(403);
  });
});

describe("the person's own declarations in the app (ADR 0379)", () => {
  it("joins a free offer without getting a web session, reports content, uses the trash and starts a placement", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const learner = await platformAccountSession(ctx);
    const app = await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, learner);
    const as = (method: "GET" | "POST" | "DELETE", url: string, payload?: object) =>
      authHeaders(app.access_token, method, url).then((headers) =>
        ctx.app.inject({ method, url, headers, ...(payload ? { payload } : {}) }),
      );

    const joined = await as("POST", `/v1/public/orgs/${owner.slug}/join`, {});
    expect(joined.statusCode, joined.body).toBe(201);
    expect(joined.json()).toEqual({ joined: true, organisation: { slug: owner.slug, name: expect.any(String) } });
    expect(joined.json()).not.toHaveProperty("token");
    // Again: still no session.
    expect((await as("POST", `/v1/public/orgs/${owner.slug}/join`, {})).json()).toMatchObject({ joined: true });

    const notice = await as("POST", "/v1/content-notices", {});
    expect(notice.json().error, notice.body).not.toBe("notice_needs_person");
    expect(notice.json().error).not.toBe("insufficient_scope");

    expect((await as("GET", "/v1/me/trash")).statusCode).toBe(200);
    expect((await as("POST", "/v1/trash/00000000-0000-4000-8000-000000000000/restore")).statusCode).toBe(404);

    const placement = await as("POST", "/v1/companion/languages/fr/placement", {});
    expect(placement.json().error, placement.body).not.toBe("placement_in_portal");
    expect(placement.json().error).not.toBe("insufficient_scope");
  });

  it("keeps an agent's session off them", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const minted = ctx.app.jwt.sign(
      {
        sub: student.user.id,
        tid: student.user.tenantId,
        roles: ["student"],
        name: "x",
        email: student.user.email,
        cid: ctx.config.cell.id,
        via: "access_token",
        scp: ["learn:read", "learn:write"],
      },
      { expiresIn: "5m" },
    );
    for (const [method, url] of [
      ["POST", "/v1/content-notices"],
      ["GET", "/v1/me/trash"],
      ["POST", "/v1/companion/languages/fr/placement"],
      ["POST", `/v1/public/orgs/${owner.slug}/join`],
    ] as const) {
      const res = await ctx.app.inject({
        method,
        url,
        headers: bearer(minted),
        ...(method === "POST" ? { payload: {} } : {}),
      });
      expect(res.statusCode, `${method} ${url}`).toBe(403);
    }
  });
});
