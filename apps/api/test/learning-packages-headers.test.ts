/**
 * Pinning tests for the response headers of learning-standards/runtime.ts: its onRequest hook (no-store on every
 * route of the module) and its onSend hook (CORS and the xAPI version on the xapi/ and fetch/ paths), also on
 * refusals, and the preflight answers of those paths.
 */
import { randomUUID } from "node:crypto";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, expect, it } from "vitest";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { cmi5Fixture, xapiFixture } from "./learning-package-fixtures.js";

let ctx: TestContext, owner: Awaited<ReturnType<typeof signup>>, learner: Awaited<ReturnType<typeof addUser>>;
beforeAll(async () => {
  ctx = await createTestApp({ scorm: { contentUrl: "http://content.test" } });
  owner = await signup(ctx.app);
  learner = await addUser(ctx.app, owner, "student");
});
afterAll(async () => {
  await ctx.close();
});

/** What the onSend hook sets on the xapi/ and fetch/ paths; the root's CORS plugin's credentials header removed. */
const XAPI = {
  "access-control-allow-origin": "*",
  "access-control-allow-credentials": undefined,
  "access-control-expose-headers": "ETag, Last-Modified, X-Experience-API-Version, X-Experience-API-Consistent-Through",
  "x-experience-api-version": "1.0.3",
  "cache-control": "no-store",
};
/** The status and the headers the hooks deal with, of one answer. */
const headersOf = (res: LightMyRequestResponse) => ({
  status: res.statusCode,
  ...Object.fromEntries(Object.keys(XAPI).map((name) => [name, res.headers[name]])),
});
/** The same, as expected on the xapi/ and fetch/ paths. */
const xapi = (status: number) => ({ status, ...XAPI });

/** A published course whose external lesson holds a package of the kind; the lesson's ID. */
async function item(kind: "cmi5" | "xapi") {
  const { course, module } = await draftCourse(ctx.app, owner.token, "Package course");
  const created = await ctx.app.inject({
    method: "POST",
    url: `/v1/modules/${module.id}/learning-objects`,
    headers: bearer(owner.token),
    payload: { type: "external", title: "Package" },
  });
  const id = created.json().learningObject.id as string;
  const imported = await ctx.app.inject({
    method: "POST",
    url: `/v1/learning-objects/${id}/external/package`,
    headers: { ...bearer(owner.token), "content-type": "application/zip" },
    payload: kind === "cmi5" ? cmi5Fixture() : xapiFixture(),
  });
  expect(imported.statusCode, imported.body).toBe(201);
  const published = await ctx.app.inject({
    method: "POST",
    url: `/v1/courses/${course.id}/publish`,
    headers: bearer(owner.token),
    payload: {},
  });
  expect(published.statusCode, published.body).toBe(200);
  return { id, imported };
}
/** A launch as the package sees it, with its launch answer; the cmi5 fetch ticket is left unspent. */
async function launch(id: string) {
  const res = await ctx.app.inject({
    method: "POST",
    url: `/v1/learning-objects/${id}/external/package/launch`,
    headers: bearer(learner.token),
    payload: {},
  });
  expect(res.statusCode, res.body).toBe(200);
  const data = res.json() as { url: string; registrationId: string };
  const entry = new URL(data.url),
    url = new URL(entry.searchParams.get("next")! + entry.hash, "http://content.test");
  const q = url.hash ? new URLSearchParams(url.hash.slice(1)) : url.searchParams;
  const auth = q.get("auth");
  const headers = { authorization: auth ?? "", "x-experience-api-version": "1.0.3" };
  const actor = JSON.parse(q.get("actor")!);
  const state =
    q.get("endpoint")! +
    "activities/state?" +
    new URLSearchParams({
      activityId: q.get("activityId")!,
      registration: data.registrationId,
      agent: JSON.stringify(actor),
    });
  return { res, q, actor, activityId: q.get("activityId")!, endpoint: q.get("endpoint")!, headers, state, data };
}
type Launch = Awaited<ReturnType<typeof launch>>;
const send = (a: Launch, method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: string) =>
  ctx.app.inject({
    method,
    url,
    headers: { ...a.headers, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { payload: body }),
  });

it("sets CORS, the xAPI version and no-store on every statements answer, refusals too", async () => {
  const a = await launch((await item("xapi")).id);
  const statement = {
    id: randomUUID(),
    actor: a.actor,
    verb: { id: "http://adlnet.gov/expapi/verbs/experienced" },
    object: { id: a.activityId },
    context: { registration: a.data.registrationId },
  };
  const url = a.endpoint + "statements";
  expect(headersOf(await send(a, "POST", url, JSON.stringify(statement)))).toEqual(xapi(200));
  expect(headersOf(await send(a, "PUT", url + "?statementId=" + statement.id, JSON.stringify(statement)))).toEqual(
    xapi(204),
  );
  expect(headersOf(await send(a, "GET", url))).toEqual(xapi(200));
  expect(headersOf(await send(a, "GET", url + "?statementId=" + statement.id))).toEqual(xapi(200));
  expect(headersOf(await send(a, "GET", a.endpoint + "about"))).toEqual(xapi(200));
  // Refusals: of the statement batch, of an unknown statement, and of a request without a session.
  expect(headersOf(await send(a, "POST", url, "[]"))).toEqual(xapi(400));
  expect(headersOf(await send(a, "GET", url + "?statementId=" + randomUUID()))).toEqual(xapi(404));
  const anonymous = await ctx.app.inject({ url, headers: { "x-experience-api-version": "1.0.3" } });
  expect(headersOf(anonymous)).toEqual(xapi(401));
});

it("sets CORS, the xAPI version and no-store on every state answer, refusals too", async () => {
  const a = await launch((await item("xapi")).id);
  const at = (stateId: string) => a.state + "&stateId=" + stateId;
  expect(headersOf(await send(a, "GET", at("LMS.LaunchData")))).toEqual(xapi(200));
  expect(headersOf(await send(a, "PUT", at("bookmark"), '{"page":1}'))).toEqual(xapi(204));
  expect(headersOf(await send(a, "POST", at("bookmark"), '{"seen":true}'))).toEqual(xapi(204));
  const read = await send(a, "GET", at("bookmark"));
  expect(headersOf(read)).toEqual(xapi(200));
  expect(read.body).toBe('{"page":1,"seen":true}');
  expect(headersOf(await send(a, "GET", a.state))).toEqual(xapi(200));
  expect(headersOf(await send(a, "DELETE", at("bookmark")))).toEqual(xapi(204));
  // Refusals: a missing state, a missing stateId, a failed precondition.
  expect(headersOf(await send(a, "GET", at("bookmark")))).toEqual(xapi(404));
  expect(headersOf(await send(a, "PUT", a.state, "{}"))).toEqual(xapi(400));
  const stale = await ctx.app.inject({
    method: "PUT",
    url: at("bookmark"),
    headers: { ...a.headers, "content-type": "application/json", "if-match": '"stale"' },
    payload: "{}",
  });
  expect(headersOf(stale)).toEqual(xapi(412));
});

it("answers the preflight of the xapi/ and fetch/ paths itself, with the hooks' headers", async () => {
  const a = await launch((await item("cmi5")).id);
  const fetchUrl = a.q.get("fetch")!;
  for (const url of [a.endpoint + "statements", a.state + "&stateId=bookmark", fetchUrl]) {
    const preflight = await ctx.app.inject({
      method: "OPTIONS",
      url,
      headers: { origin: "null", "access-control-request-method": "PUT" },
    });
    expect({
      ...headersOf(preflight),
      methods: preflight.headers["access-control-allow-methods"],
      allowed: preflight.headers["access-control-allow-headers"],
      body: preflight.body,
    }).toEqual({
      ...xapi(204),
      methods: "GET,POST,PUT,DELETE,OPTIONS",
      allowed: "Authorization,Content-Type,X-Experience-API-Version,If-Match,If-None-Match",
      body: "",
    });
  }
  // The fetch ticket's answers, the token and the spent ticket alike.
  expect(headersOf(await ctx.app.inject({ method: "POST", url: fetchUrl }))).toEqual(xapi(200));
  expect(headersOf(await ctx.app.inject({ method: "POST", url: fetchUrl }))).toEqual(xapi(200));
  expect(headersOf(await ctx.app.inject({ method: "POST", url: fetchUrl.replace(/[^/]+$/, "short") }))).toEqual(
    xapi(400),
  );
});

it("sets no-store but no xAPI headers on import and launch, refusals too", async () => {
  const lesson = await item("cmi5");
  const plain = (res: LightMyRequestResponse) => ({
    status: res.statusCode,
    cacheControl: res.headers["cache-control"],
    version: res.headers["x-experience-api-version"],
    expose: res.headers["access-control-expose-headers"],
  });
  const none = (status: number) => ({ status, cacheControl: "no-store", version: undefined, expose: undefined });
  expect(plain(lesson.imported)).toEqual(none(201));
  expect(plain((await launch(lesson.id)).res)).toEqual(none(200));
  const refusedImport = await ctx.app.inject({
    method: "POST",
    url: `/v1/learning-objects/${lesson.id}/external/package`,
    headers: { ...bearer(owner.token), "content-type": "application/zip" },
    payload: Buffer.from("not a zip"),
  });
  expect(plain(refusedImport)).toEqual(none(400));
  const refusedLaunch = await ctx.app.inject({
    method: "POST",
    url: `/v1/learning-objects/${lesson.id}/external/package/launch`,
    headers: bearer(learner.token),
    payload: { unitId: "https://publisher.example/other" },
  });
  expect(plain(refusedLaunch)).toEqual(none(404));
});
