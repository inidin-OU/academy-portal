import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { SignJWT, createRemoteJWKSet, exportJWK, generateKeyPair, jwtVerify } from "jose";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { AgsClient, ltiGradesHandler } from "../src/lti/ags.js";

const LTI = "https://purl.imsglobal.org/spec/lti/claim/";
let ctx: TestContext;
let apiUrl: string;

/**
 * A minimal LMS acting as an LTI 1.3 platform: signs launches with its own
 * key, exposes its JWKS, issues AGS tokens only for valid tool assertions,
 * and records the scores it receives.
 */
async function fakeLms() {
  const { publicKey, privateKey } = await generateKeyPair("RS256", { extractable: true });
  const jwk = { ...(await exportJWK(publicKey)), kid: "lms-1", alg: "RS256", use: "sig" };
  const scores: { url: string; body: Record<string, unknown> }[] = [];
  const tokenRequests: Record<string, string>[] = [];
  let base = "";
  const server: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
      const url = new URL(req.url!, base);
      if (url.pathname === "/jwks")
        return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ keys: [jwk] }));
      if (url.pathname === "/token") {
        const form = Object.fromEntries(new URLSearchParams(body));
        tokenRequests.push(form);
        try {
          // The tool proves who it is with a JWT signed by its published key.
          const { payload } = await jwtVerify(
            form.client_assertion!,
            createRemoteJWKSet(new URL(`${apiUrl}/.well-known/jwks.json`)),
            { audience: `${base}/token` },
          );
          if (!payload.iss?.startsWith("academy-tool") || payload.sub !== payload.iss)
            throw new Error("not the registered tool");
        } catch {
          return res.writeHead(401).end();
        }
        return res
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify({ access_token: "lms-access-token", expires_in: 3600, scope: form.scope }));
      }
      if (url.pathname.endsWith("/scores")) {
        if (
          req.headers.authorization !== "Bearer lms-access-token" ||
          req.headers["content-type"] !== "application/vnd.ims.lis.v1.score+json"
        )
          return res.writeHead(401).end();
        scores.push({ url: url.toString(), body: JSON.parse(body) });
        return res.writeHead(200).end();
      }
      res.writeHead(404).end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    base,
    issuer: "https://lms.example.edu",
    scores,
    tokenRequests,
    /** What the LMS posts back to the tool's launch URL after its OIDC step. */
    idToken: (
      claims: Record<string, unknown>,
      opts: { nonce: string; clientId: string; key?: CryptoKey; sub?: string },
    ) =>
      new SignJWT({ nonce: opts.nonce, [`${LTI}version`]: "1.3.0", [`${LTI}deployment_id`]: "dep-1", ...claims })
        .setProtectedHeader({ alg: "RS256", kid: "lms-1" })
        .setIssuer("https://lms.example.edu")
        .setAudience(opts.clientId)
        .setSubject(opts.sub ?? "lms-user-1")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(opts.key ?? privateKey),
    close: () => new Promise((r) => server.close(r)),
  };
}

let lms: Awaited<ReturnType<typeof fakeLms>>;
beforeAll(async () => {
  ctx = await createTestApp();
  await ctx.app.listen({ port: 0, host: "127.0.0.1" });
  apiUrl = `http://127.0.0.1:${(ctx.app.server.address() as AddressInfo).port}`;
  lms = await fakeLms();
});
afterAll(async () => {
  await lms.close();
  await ctx.close();
});

const call = (user: AuthResponse | string, method: "GET" | "POST" | "DELETE" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(typeof user === "string" ? user : user.token),
    ...(payload ? { payload } : {}),
  });

let current = "";
async function setup() {
  // Each registration is a distinct LMS client id (unique per issuer across all organisations).
  current = `academy-tool-${randomUUID().slice(0, 8)}`;
  const owner = await signup(ctx.app);
  const { course, module, lo } = await draftCourse(ctx.app, owner.token, "Networking 101");
  const reading = (
    await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
      type: "reading",
      title: "Notes",
      content: { body: "x" },
    })
  ).json().learningObject;
  await call(owner, "POST", `/v1/courses/${course.id}/publish`);
  const reg = await call(owner, "POST", "/v1/admin/lti/platforms", {
    name: "University LMS",
    issuer: lms.issuer,
    clientId: current,
    deploymentIds: ["dep-1"],
    authLoginUrl: `${lms.base}/auth`,
    authTokenUrl: `${lms.base}/token`,
    jwksUrl: `${lms.base}/jwks`,
  });
  expect(reg.statusCode, reg.body).toBe(201);
  // The course was linked through this platform's course picker.
  await ctx.services
    .sql`insert into lti_resource_links (platform_id, course_id, tenant_id) values (${reg.json().platform.id}, ${course.id}, ${owner.user.tenantId})`;
  return { owner, course, lo, reading, platform: reg.json().platform };
}

/** Steps 1–2 of a launch, as the browser would make them. */
async function launch(
  claims: Record<string, unknown>,
  opts: { sub?: string; tamper?: "nonce" | "key" | "replay" } = {},
) {
  const login = await ctx.app.inject({
    method: "GET",
    url: `/v1/lti/login?iss=${encodeURIComponent(lms.issuer)}&login_hint=hint&target_link_uri=${encodeURIComponent(`${apiUrl}/v1/lti/launch`)}&client_id=${current}`,
  });
  expect(login.statusCode).toBe(302);
  const auth = new URL(login.headers.location as string);
  expect(auth.origin + auth.pathname).toBe(`${lms.base}/auth`);
  expect(Object.fromEntries(auth.searchParams)).toMatchObject({
    response_type: "id_token",
    response_mode: "form_post",
    scope: "openid",
    prompt: "none",
    client_id: current,
  });
  const nonce = opts.tamper === "nonce" ? "someone-elses-nonce" : auth.searchParams.get("nonce")!;
  const key = opts.tamper === "key" ? (await generateKeyPair("RS256")).privateKey : undefined;
  const idToken = await lms.idToken(claims, { nonce, key, sub: opts.sub, clientId: current });
  const post = () =>
    ctx.app.inject({
      method: "POST",
      url: "/v1/lti/launch",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: new URLSearchParams({ id_token: idToken, state: auth.searchParams.get("state")! }).toString(),
    });
  const res = await post();
  return opts.tamper === "replay" ? post() : res;
}

/** The fragment of a launch's redirect, with the session its one-time ticket is redeemed for. */
async function fragment(location: string): Promise<Record<string, string>> {
  const hash = Object.fromEntries(new URLSearchParams(new URL(location).hash.slice(1)));
  expect(hash.token).toBeUndefined();
  if (!hash.ticket) return hash;
  const res = await ctx.app.inject({ method: "POST", url: "/v1/launch/redeem", payload: { ticket: hash.ticket } });
  expect(res.statusCode, res.body).toBe(200);
  // A ticket works once.
  expect(
    (await ctx.app.inject({ method: "POST", url: "/v1/launch/redeem", payload: { ticket: hash.ticket } })).statusCode,
  ).toBe(404);
  return { ...hash, token: res.json().token };
}

describe("LTI 1.3", () => {
  it("lets an instructor pick a course from inside the LMS (deep linking)", async () => {
    const { course } = await setup();
    const res = await launch(
      {
        [`${LTI}message_type`]: "LtiDeepLinkingRequest",
        [`${LTI}roles`]: ["http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor"],
        "https://purl.imsglobal.org/spec/lti-dl/claim/deep_linking_settings": {
          deep_link_return_url: `${lms.base}/dl-return`,
          accept_types: ["ltiResourceLink"],
          data: "opaque-123",
        },
        name: "Ida Instructor",
        email: "ida@uni.example",
      },
      { sub: "lms-instructor-1" },
    );
    expect(res.statusCode, res.body).toBe(302);
    expect(res.headers.location).toMatch(/^http:\/\/localhost:3000\/lti\/deep-link#/);
    const { token, context } = await fragment(res.headers.location as string);
    // An LMS instructor is no trainer of the organisation: a picker, nothing else.
    expect((await call(token!, "GET", "/v1/me")).json().user).toMatchObject({
      name: "Ida Instructor",
      roles: ["student"],
    });
    expect((await call(token!, "GET", `/v1/courses/${course.id}`)).json().error).toBe("lms_guest");

    const picked = await call(token!, "POST", "/v1/lti/deep-link/respond", { contextId: context, courseId: course.id });
    expect(picked.statusCode, picked.body).toBe(200);
    const { returnUrl, jwt } = picked.json();
    expect(returnUrl).toBe(`${lms.base}/dl-return`);
    // The LMS verifies the response against the tool's published keys.
    const { payload } = await jwtVerify(jwt, createRemoteJWKSet(new URL(`${apiUrl}/.well-known/jwks.json`)), {
      issuer: current,
      audience: lms.issuer,
    });
    expect(payload[`${LTI}message_type`]).toBe("LtiDeepLinkingResponse");
    expect(payload["https://purl.imsglobal.org/spec/lti-dl/claim/data"]).toBe("opaque-123");
    expect(payload["https://purl.imsglobal.org/spec/lti-dl/claim/content_items"]).toEqual([
      expect.objectContaining({
        type: "ltiResourceLink",
        title: "Networking 101",
        custom: { course_id: course.id },
        lineItem: expect.objectContaining({ scoreMaximum: 100 }),
      }),
    ]);
    // A selection is single-use.
    expect(
      (await call(token!, "POST", "/v1/lti/deep-link/respond", { contextId: context, courseId: course.id })).statusCode,
    ).toBe(410);
  });

  it("signs a learner in from the LMS and sends their progress to the gradebook", async () => {
    const { owner, course, lo, reading } = await setup();
    const res = await launch({
      [`${LTI}message_type`]: "LtiResourceLinkRequest",
      [`${LTI}roles`]: ["http://purl.imsglobal.org/vocab/lis/v2/membership#Learner"],
      [`${LTI}resource_link`]: { id: "link-1" },
      [`${LTI}custom`]: { course_id: course.id },
      "https://purl.imsglobal.org/spec/lti-ags/claim/endpoint": {
        scope: ["https://purl.imsglobal.org/spec/lti-ags/scope/score"],
        lineitem: `${lms.base}/courses/7/lineitems/42?x=1`,
      },
      given_name: "Lea",
      family_name: "Learner",
    });
    expect(res.statusCode, res.body).toBe(302);
    const { token, next } = await fragment(res.headers.location as string);
    expect(next).toBe(`/lms/${course.id}`);
    const me = (await call(token!, "GET", "/v1/me")).json().user;
    expect(me).toMatchObject({
      name: "Lea Learner",
      roles: ["student"],
      email: expect.stringMatching(/@lti\.invalid$/),
    });
    // Launching again maps to the same account.
    const again = await fragment(
      (await launch({ [`${LTI}message_type`]: "LtiResourceLinkRequest", [`${LTI}custom`]: { course_id: course.id } }))
        .headers.location as string,
    );
    expect((await call(again.token!, "GET", "/v1/me")).json().user.id).toBe(me.id);

    const grades = ltiGradesHandler(ctx.services.sql, new AgsClient(ctx.services.toolKeys));
    const completed = (loId: string) => ({
      specversion: "1.0" as const,
      id: randomUUID(),
      source: "test",
      type: "lo.completed",
      time: new Date().toISOString(),
      datacontenttype: "application/json" as const,
      tenantid: owner.user.tenantId,
      data: { learningObjectId: loId, courseId: course.id, userId: me.id },
    });
    await call(token!, "PUT", `/v1/learning-objects/${reading.id}/progress`, { completed: true });
    await grades(completed(reading.id));
    await call(token!, "PUT", `/v1/learning-objects/${lo.id}/progress`, { completed: true });
    await grades(completed(lo.id));
    await grades(completed(lo.id)); // redelivery: nothing new to send

    expect(lms.scores.map((s) => [s.body.scoreGiven, s.body.activityProgress, s.body.gradingProgress])).toEqual([
      [50, "InProgress", "Pending"],
      [100, "Completed", "FullyGraded"],
    ]);
    expect(lms.scores[0]).toMatchObject({
      url: `${lms.base}/courses/7/lineitems/42/scores?x=1`,
      body: { userId: "lms-user-1", scoreMaximum: 100 },
    });
    expect(lms.tokenRequests[0]).toMatchObject({
      grant_type: "client_credentials",
      scope: "https://purl.imsglobal.org/spec/lti-ags/scope/score",
    });

    const log = (await call(owner, "GET", "/v1/admin/audit")).json().entries.map((e: { action: string }) => e.action);
    expect(log).toEqual(expect.arrayContaining(["lti.platform_registered", "lti.user_linked"]));
  });

  it("rejects forged, replayed and misdirected launches", async () => {
    const { owner, course } = await setup();
    const base = { [`${LTI}message_type`]: "LtiResourceLinkRequest" };
    expect((await launch(base, { tamper: "key" })).statusCode).toBe(401);
    expect((await launch(base, { tamper: "nonce" })).statusCode).toBe(401);
    expect((await launch(base, { tamper: "replay" })).statusCode).toBe(401);
    expect((await launch({ ...base, [`${LTI}deployment_id`]: "dep-unknown" })).statusCode).toBe(403);
    expect((await launch({ ...base, [`${LTI}version`]: "1.1" })).statusCode).toBe(400);
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: "/v1/lti/login?iss=https://nobody.example&login_hint=x&target_link_uri=y",
        })
      ).statusCode,
    ).toBe(400);
    // An LMS cannot sign someone in as the organisation's administrator: the address it asserts finds nobody.
    const sneaky = await launch(
      { ...base, email: owner.user.email, [`${LTI}custom`]: { course_id: course.id } },
      { sub: "lms-sneaky" },
    );
    expect(sneaky.statusCode).toBe(302);
    const who = (await call((await fragment(sneaky.headers.location as string)).token!, "GET", "/v1/me")).json().user;
    expect(who.id).not.toBe(owner.user.id);
    expect(who).toMatchObject({ roles: ["student"], email: expect.stringMatching(/@lti\.invalid$/) });
    // Deep linking is for instructors only.
    expect(
      (
        await launch(
          {
            [`${LTI}message_type`]: "LtiDeepLinkingRequest",
            "https://purl.imsglobal.org/spec/lti-dl/claim/deep_linking_settings": { deep_link_return_url: "x" },
          },
          { sub: "lms-student-9" },
        )
      ).statusCode,
    ).toBe(403);
  });

  it("never signs in as the member whose address the LMS asserts, and makes nothing that outlasts the launch", async () => {
    const { owner, course } = await setup();
    const colleague = await addUser(ctx.app, owner, "student");
    // The LMS names a colleague's address; the launch gets a person of its own.
    const res = await launch(
      {
        [`${LTI}message_type`]: "LtiResourceLinkRequest",
        [`${LTI}custom`]: { course_id: course.id },
        email: colleague.user.email,
        name: "Not the colleague",
      },
      { sub: "lms-pretender" },
    );
    expect(res.statusCode, res.body).toBe(302);
    const token = (await fragment(res.headers.location as string)).token!;
    const me = (await call(token, "GET", "/v1/me")).json().user;
    expect(me.id).not.toBe(colleague.user.id);
    expect(me.email).toMatch(/@lti\.invalid$/);
    // No access token, no agent's consent, no paired device for a person an LMS made.
    for (const [url, body] of [
      ["/v1/me/tokens", { name: "Agent" }],
      ["/v1/me/devices/pairings", {}],
      [
        "/v1/oauth/authorize",
        {
          clientId: randomUUID(),
          redirectUri: "https://agent.example/callback",
          codeChallenge: "x".repeat(43),
          allow: true,
        },
      ],
    ] as const) {
      const refused = await call(token, "POST", url, body);
      expect(refused.statusCode, url).toBe(403);
      expect(refused.json().error, url).toBe("lms_guest");
    }
    // The colleague's own session can still make one.
    expect((await call(colleague, "POST", "/v1/me/tokens", { name: "Mine" })).json().error).not.toBe("lms_guest");
  });

  it("keeps registrations per organisation and requires an admin", async () => {
    const { owner, platform } = await setup();
    const learner = await addUser(ctx.app, owner, "student");
    expect((await call(learner, "GET", "/v1/admin/lti/platforms")).statusCode).toBe(403);
    const other = await signup(ctx.app);
    expect((await call(other, "GET", "/v1/admin/lti/platforms")).json().platforms).toEqual([]);
    expect((await call(other, "DELETE", `/v1/admin/lti/platforms/${platform.id}`)).statusCode).toBe(404);
    const tool = (await call(owner, "GET", "/v1/admin/lti/tool")).json().tool;
    expect(tool.jwksUrl).toMatch(/\/\.well-known\/jwks\.json$/);
    expect((await ctx.app.inject({ method: "GET", url: "/.well-known/jwks.json" })).json().keys[0]).toMatchObject({
      kty: "RSA",
      alg: "RS256",
      use: "sig",
    });
    expect((await call(owner, "DELETE", `/v1/admin/lti/platforms/${platform.id}`)).statusCode).toBe(204);
  });

  it("keeps an LMS registered by two organisations apart: each launches through its own login address", async () => {
    const { platform: first } = await setup();
    // Another organisation registers the same issuer and client id.
    const other = await signup(ctx.app);
    const again = await call(other, "POST", "/v1/admin/lti/platforms", {
      name: "Same LMS",
      issuer: lms.issuer,
      clientId: current,
      deploymentIds: ["dep-1"],
      authLoginUrl: `${lms.base}/auth`,
      authTokenUrl: `${lms.base}/token`,
      jwksUrl: `${lms.base}/jwks`,
    });
    expect(again.statusCode, again.body).toBe(201);
    const second = again.json().platform;
    expect(second.loginUrl.endsWith(`/v1/lti/r/${second.id}/login`)).toBe(true);
    const stateOf = async (url: string) => {
      const res = await ctx.app.inject({
        method: "GET",
        url: `${url}?iss=${encodeURIComponent(lms.issuer)}&login_hint=hint&target_link_uri=${encodeURIComponent(`${apiUrl}/v1/lti/launch`)}&client_id=${current}`,
      });
      expect(res.statusCode, res.body).toBe(302);
      const state = new URL(res.headers.location as string).searchParams.get("state")!;
      return JSON.parse((await ctx.services.redis.get(`lti:state:${state}`))!).platformId as string;
    };
    // The shared address keeps going to the first registration, each own address to its own.
    expect(await stateOf("/v1/lti/login")).toBe(first.id);
    expect(await stateOf(`/v1/lti/r/${second.id}/login`)).toBe(second.id);
    expect(await stateOf(`/v1/lti/r/${first.id}/login`)).toBe(first.id);
    // An own address answers only its own LMS.
    const wrong = await ctx.app.inject({
      method: "GET",
      url: `/v1/lti/r/${second.id}/login?iss=https://other.example&login_hint=x&target_link_uri=x&client_id=${current}`,
    });
    expect(wrong.json().error).toBe("unknown_platform");
    // A second registration in the same organisation is refused, without naming anyone else.
    const dup = await call(other, "POST", "/v1/admin/lti/platforms", {
      name: "Twice",
      issuer: lms.issuer,
      clientId: current,
      deploymentIds: ["dep-1"],
      authLoginUrl: `${lms.base}/auth`,
      authTokenUrl: `${lms.base}/token`,
      jwksUrl: `${lms.base}/jwks`,
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().message).toContain("your organisation");
  });

  it("returns the course-selection error for a course identifier with misplaced separators", async () => {
    const { course } = await setup();
    const mistyped = course.id.replace(/^(.{7})(.)-/, "$1-$2");
    const result = await launch({
      [`${LTI}message_type`]: "LtiResourceLinkRequest",
      [`${LTI}custom`]: { course_id: mistyped },
    });
    expect(result.statusCode).toBe(400);
    expect(result.json().error).toBe("lti_no_course");
  });

  it("opens only courses this platform's course picker linked, and records the enrolment", async () => {
    const { owner } = await setup();
    // A published, restricted course nobody linked to this LMS: a custom course_id alone opens nothing.
    const { course: internal } = await draftCourse(ctx.app, owner.token, "Internal HR training");
    await call(owner, "POST", `/v1/courses/${internal.id}/publish`);
    const res = await launch(
      { [`${LTI}message_type`]: "LtiResourceLinkRequest", [`${LTI}custom`]: { course_id: internal.id } },
      { sub: "lms-curious" },
    );
    expect(res.json().error).toBe("lti_no_course");
    const [enrolled] = await ctx.services.sql`select 1 from course_enrollments where course_id = ${internal.id}`;
    expect(enrolled).toBeUndefined();
  });
});
