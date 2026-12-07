import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { exportJWK, generateKeyPair, SignJWT, decodeJwt, jwtVerify, createLocalJWKSet } from "jose";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";
import { exportUserData, eraseUser } from "../src/compliance/privacy.js";
import { withTenant } from "../src/db/client.js";
import { openProgramRound } from "./learning-package-fixtures.js";

let ctx: TestContext, owner: Awaited<ReturnType<typeof signup>>, learner: Awaited<ReturnType<typeof addUser>>;
let keys: Awaited<ReturnType<typeof generateKeyPair>>, publicKeys: Record<string, unknown>, toolId: string;
const base = loadConfig().cell.apiUrl + "/v1/learning-standards";
const LTI = "https://purl.imsglobal.org/spec/lti/claim/",
  AGS = "https://purl.imsglobal.org/spec/lti-ags/";
const call = (method: "GET" | "POST" | "PUT" | "PATCH", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
beforeAll(async () => {
  ctx = await createTestApp();
  owner = await signup(ctx.app);
  learner = await addUser(ctx.app, owner, "student");
  keys = await generateKeyPair("RS256", { extractable: true });
  publicKeys = { keys: [{ ...(await exportJWK(keys.publicKey)), kid: "test", alg: "RS256", use: "sig" }] };
  const r = await call("POST", "/v1/learning-standards/tools", owner.token, {
    name: "Test tool",
    loginUrl: "https://tool.example/login",
    redirectUris: ["https://tool.example/launch"],
    publicKeys,
  });
  expect(r.statusCode, r.body).toBe(201);
  toolId = r.json().tool.id;
});
afterAll(async () => {
  await ctx.close();
});
async function item() {
  const { course, module } = await draftCourse(ctx.app, owner.token, "External learning");
  const r = await call("POST", `/v1/modules/${module.id}/learning-objects`, owner.token, {
    type: "external",
    title: "External lesson",
  });
  expect(r.statusCode, r.body).toBe(201);
  const id = r.json().learningObject.id;
  expect(
    (
      await call("PUT", `/v1/learning-objects/${id}/external/lti`, owner.token, {
        toolId,
        targetUrl: "https://tool.example/launch",
        passThreshold: 0.7,
      })
    ).statusCode,
  ).toBe(200);
  expect((await call("POST", `/v1/courses/${course.id}/publish`, owner.token, {})).statusCode).toBe(200);
  return { id, courseId: course.id };
}
async function initiate(id: string) {
  const r = await call("POST", `/v1/learning-objects/${id}/external/lti/launch`, learner.token, {});
  expect(r.statusCode, r.body).toBe(200);
  const start = await ctx.app.inject({ url: r.json().url });
  expect(start.statusCode, start.body).toBe(302);
  const hint = new URL(String(start.headers.location)).searchParams.get("login_hint")!;
  const cookie = String(start.headers["set-cookie"]).split(";")[0]!;
  const q = new URLSearchParams({
    scope: "openid",
    response_type: "id_token",
    response_mode: "form_post",
    prompt: "none",
    client_id: toolId,
    redirect_uri: "https://tool.example/launch",
    login_hint: hint,
    nonce: randomUUID(),
    state: "tool-state",
  });
  return {
    url: base + "/authorize?" + q,
    cookie,
    attemptId: r.json().attemptId as string,
    startUrl: r.json().url as string,
  };
}
async function launch(id: string) {
  const start = await initiate(id);
  const r = await ctx.app.inject({ url: start.url, headers: { cookie: start.cookie } });
  expect(r.statusCode, r.body).toBe(200);
  const jwt = /name="id_token" value="([^"]+)"/.exec(r.body)![1]!;
  return { ...start, jwt, claims: decodeJwt(jwt) };
}
async function access(assertionKey = keys.privateKey, jti = randomUUID()) {
  const assertion = await new SignJWT({ jti })
    .setProtectedHeader({ alg: "RS256", kid: "test" })
    .setIssuer(toolId)
    .setSubject(toolId)
    .setAudience(base + "/token")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(assertionKey);
  const payload = {
    grant_type: "client_credentials",
    client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
    client_assertion: assertion,
    scope: AGS + "scope/score",
  };
  return { response: await ctx.app.inject({ method: "POST", url: base + "/token", payload }), payload };
}
async function score(a: Awaited<ReturnType<typeof launch>>, token: string, extra: Record<string, unknown> = {}) {
  return ctx.app.inject({
    method: "POST",
    url: base + "/lineitems/" + a.attemptId + "/scores",
    headers: { ...bearer(token), "content-type": "application/vnd.ims.lis.v1.score+json" },
    payload: {
      userId: a.claims.sub,
      timestamp: new Date(Date.now() + 1000).toISOString(),
      scoreGiven: 80,
      scoreMaximum: 100,
      activityProgress: "Completed",
      gradingProgress: "FullyGraded",
      ...extra,
    },
  });
}
it("launches a signed pseudonymous LTI resource and accepts only final passing AGS scores", async () => {
  const i = await item(),
    a = await launch(i.id);
  const verified = await jwtVerify(a.jwt, createLocalJWKSet(await ctx.services.toolKeys.jwks()), {
    issuer: loadConfig().cell.apiUrl,
    audience: toolId,
  });
  expect(verified.payload[LTI + "message_type"]).toBe("LtiResourceLinkRequest");
  expect(verified.payload[LTI + "deployment_id"]).toBe(toolId);
  expect(verified.payload.email).toBeUndefined();
  expect(verified.payload.name).toBeUndefined();
  expect(verified.payload.sub).not.toBe(learner.user.id);
  const { response } = await access();
  expect(response.statusCode, response.body).toBe(200);
  const token = response.json().access_token;
  const pending = await score(a, token, { gradingProgress: "PendingManual" });
  expect(pending.statusCode, pending.body).toBe(204);
  expect(
    (
      await ctx.services
        .sql`select learning_object_id from lo_progress where user_id=${learner.user.id} and learning_object_id=${i.id} and status='completed'`
    ).length,
  ).toBe(0);
  const completed = await score(a, token, { timestamp: new Date(Date.now() + 2000).toISOString() });
  expect(completed.statusCode, completed.body).toBe(204);
  expect(
    (
      await ctx.services
        .sql`select status from lo_progress where user_id=${learner.user.id} and learning_object_id=${i.id}`
    )[0]?.status,
  ).toBe("completed");
  // Exact retries cannot recreate progress deleted for a new learning round.
  await ctx.services.sql`delete from lo_progress where user_id=${learner.user.id} and learning_object_id=${i.id}`;
  expect((await score(a, token, { timestamp: new Date(Date.now() + 3000).toISOString() })).statusCode).toBe(204);
  expect(
    (
      await ctx.services
        .sql`select learning_object_id from lo_progress where user_id=${learner.user.id} and learning_object_id=${i.id}`
    ).length,
  ).toBe(0);
});
it("keeps LTI attempts and scores of past rounds when the lesson is removed (ADR 0075)", async () => {
  const i = await item(),
    a = await launch(i.id);
  const token = (await access()).response.json().access_token;
  expect((await score(a, token)).statusCode).toBe(204);
  const removed = await ctx.app.inject({
    method: "DELETE",
    url: `/v1/learning-objects/${i.id}`,
    headers: bearer(owner.token),
  });
  expect(removed.statusCode, removed.body).toBeLessThan(300);
  const [attempt] = await ctx.services.sql<
    { learningObjectId: string; courseVersionId: string; score: number; completedAt: Date | null }[]
  >`
    select learning_object_id,course_version_id,score,completed_at from lti_resource_attempts where id=${a.attemptId}`;
  expect(attempt).toMatchObject({ learningObjectId: i.id, score: 0.8 });
  expect(attempt!.completedAt).not.toBeNull();
  const [v] = await ctx.services.sql<
    { snapshot: unknown }[]
  >`select snapshot from course_versions where id=${attempt!.courseVersionId}`;
  expect(JSON.stringify(v!.snapshot)).toContain(i.id);
  expect((await score(a, token, { timestamp: new Date(Date.now() + 5000).toISOString() })).statusCode).toBe(404);
});
it("binds login to browser, client and registered redirect, and consumes it once", async () => {
  const i = await item(),
    a = await initiate(i.id);
  expect((await ctx.app.inject({ url: a.url })).statusCode).toBe(403);
  expect(
    (
      await ctx.app.inject({
        url: a.url.replace(
          encodeURIComponent("https://tool.example/launch"),
          encodeURIComponent("https://evil.example/"),
        ),
        headers: { cookie: a.cookie },
      })
    ).statusCode,
  ).toBe(403);
  expect((await ctx.app.inject({ url: a.url, headers: { cookie: a.cookie } })).statusCode).toBe(200);
  expect((await ctx.app.inject({ url: a.url, headers: { cookie: a.cookie } })).statusCode).toBe(403);
  expect((await ctx.app.inject({ url: a.startUrl })).statusCode).toBe(403);
});
it("rejects forged assertions, assertion replay, forged subjects and wrong tools", async () => {
  const i = await item(),
    a = await launch(i.id);
  const wrong = await generateKeyPair("RS256");
  expect((await access(wrong.privateKey)).response.statusCode).toBe(403);
  const auth = await access();
  expect(auth.response.statusCode).toBe(200);
  expect((await ctx.app.inject({ method: "POST", url: base + "/token", payload: auth.payload })).statusCode).toBe(403);
  expect((await score(a, auth.response.json().access_token, { userId: randomUUID() })).statusCode).toBe(404);
  expect((await score(a, owner.token)).statusCode).toBe(403);
  expect((await score(a, auth.response.json().access_token, { scoreGiven: 101 })).statusCode).toBe(400);
  expect(
    (await score(a, auth.response.json().access_token, { timestamp: "2000-01-01T00:00:00.000Z" })).statusCode,
  ).toBe(400);
});
it("blocks changed course versions, superseded launches and manual completion", async () => {
  const i = await item(),
    a = await launch(i.id),
    auth = (await access()).response.json().access_token;
  const newer = await launch(i.id);
  expect((await score(a, auth)).statusCode).toBe(409);
  await call("PATCH", `/v1/learning-objects/${i.id}`, owner.token, { title: "Changed" });
  expect((await score(newer, auth)).statusCode).toBe(409);
  const manual = await call("PUT", `/v1/learning-objects/${i.id}/progress`, learner.token, { completed: true });
  expect(manual.statusCode, manual.body).toBe(400);
});
it("rejects scores from before a new programme round and allows a fresh launch", async () => {
  const i = await item(),
    a = await launch(i.id),
    auth = (await access()).response.json().access_token;
  await openProgramRound(ctx, owner.user.tenantId, learner.user.id, owner.user.id, i.courseId);
  expect((await score(a, auth)).statusCode).toBe(409);
  expect(
    (
      await ctx.services
        .sql`select status from lo_progress where user_id=${learner.user.id} and learning_object_id=${i.id}`
    ).length,
  ).toBe(0);
  const fresh = await launch(i.id),
    result = await score(fresh, auth);
  expect(result.statusCode, result.body).toBe(204);
  expect(
    (
      await ctx.services
        .sql`select status from lo_progress where user_id=${learner.user.id} and learning_object_id=${i.id}`
    )[0]?.status,
  ).toBe("completed");
});
it("separates tenants and enforces current roles and immediate tool disablement", async () => {
  const i = await item(),
    a = await launch(i.id),
    auth = (await access()).response.json().access_token;
  const outsider = await signup(ctx.app);
  expect(
    (
      await call("PUT", `/v1/learning-objects/${i.id}/external/lti`, outsider.token, {
        toolId,
        targetUrl: "https://tool.example/launch",
      })
    ).statusCode,
  ).toBe(404);
  expect((await call("GET", "/v1/learning-standards/tools", learner.token)).statusCode).toBe(403);
  const teacher = await addUser(ctx.app, owner, "trainer");
  await ctx.services.sql`update users set roles=array['student'] where id=${teacher.user.id}`;
  expect(
    (
      await call("PUT", `/v1/learning-objects/${i.id}/external/lti`, teacher.token, {
        toolId,
        targetUrl: "https://tool.example/launch",
      })
    ).statusCode,
  ).toBe(403);
  expect(
    (await call("PATCH", "/v1/learning-standards/tools/" + toolId, owner.token, { enabled: false })).statusCode,
  ).toBe(200);
  expect((await score(a, auth)).statusCode).toBe(404);
  expect((await access()).response.statusCode).toBe(403);
  await call("PATCH", "/v1/learning-standards/tools/" + toolId, owner.token, { enabled: true });
});
it("carries the tool's final score into the training round's result (ADR 0078)", async () => {
  const i = await item();
  const team = (await call("POST", "/v1/teams", owner.token, { name: "Tool learners" })).json().team;
  await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: [learner.user.id] });
  await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, { courseId: i.courseId, kind: "mandatory" });
  // The course's other lesson is done first.
  for (const other of await ctx.services.sql<
    { id: string }[]
  >`select lo.id from learning_objects lo join course_modules m on m.id=lo.module_id where m.course_id=${i.courseId} and lo.id<>${i.id}`)
    await call("PUT", `/v1/learning-objects/${other.id}/progress`, learner.token, { completed: true });
  const a = await launch(i.id),
    token = (await access()).response.json().access_token;
  // Not yet final: no result, and no completion.
  expect((await score(a, token, { gradingProgress: "PendingManual", scoreGiven: 40 })).statusCode).toBe(204);
  expect(
    (await score(a, token, { timestamp: new Date(Date.now() + 2000).toISOString(), scoreGiven: 90 })).statusCode,
  ).toBe(204);
  const [round] = await ctx.services.sql<
    { status: string; score: string | null }[]
  >`select r.status,r.score from training_records r
    join training_requirements q on q.id=r.requirement_id where r.user_id=${learner.user.id} and q.course_id=${i.courseId}`;
  expect(round).toMatchObject({ status: "completed" });
  expect(Number(round!.score)).toBeCloseTo(0.9, 4);
});
it("rejects private keys and direct resource attachment, and exports and erases LTI personal data", async () => {
  const privateKey = await exportJWK(keys.privateKey);
  expect(
    (
      await call("POST", "/v1/learning-standards/tools", owner.token, {
        name: "Invalid",
        loginUrl: "https://tool.example/login",
        redirectUris: ["https://tool.example/launch"],
        publicKeys: { keys: [{ ...privateKey, kid: "bad" }] },
      })
    ).statusCode,
  ).toBe(400);
  const i = await item();
  expect(
    (await call("PATCH", `/v1/learning-objects/${i.id}`, owner.token, { content: { kind: "lti", toolId } })).statusCode,
  ).toBe(400);
  const exported = await withTenant(ctx.services.sql, { tenantId: owner.user.tenantId }, (tx) =>
    exportUserData(tx, owner.user.tenantId, learner.user.id, ctx.services.keyring),
  );
  expect((exported.learningStandards as { attempts: unknown[] }).attempts.length).toBeGreaterThan(0);
  await withTenant(ctx.services.sql, { tenantId: owner.user.tenantId }, (tx) => eraseUser(tx, learner.user.id));
  expect((await ctx.services.sql`select id from lti_subjects where user_id=${learner.user.id}`).length).toBe(0);
  expect((await ctx.services.sql`select id from lti_resource_attempts where user_id=${learner.user.id}`).length).toBe(
    0,
  );
});
