/**
 * Pinning tests for the package LRS's xAPI state route (learning-standards/runtime.ts): the agent and stateId
 * checks, LMS.LaunchData, preconditions, merging, and the size and count limits per state and registration.
 */
import { createHash, randomUUID } from "node:crypto";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, expect, it } from "vitest";
import { CMI5_CATEGORY, SESSION_EXT } from "../src/interop/cmi5.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { cmi5Fixture } from "./learning-package-fixtures.js";

let ctx: TestContext, owner: Awaited<ReturnType<typeof signup>>, learner: Awaited<ReturnType<typeof addUser>>;
beforeAll(async () => {
  ctx = await createTestApp({ scorm: { contentUrl: "http://content.test" } });
  owner = await signup(ctx.app);
  learner = await addUser(ctx.app, owner, "student");
});
afterAll(async () => {
  await ctx.close();
});

const MB = 1024 * 1024;
// `path`: a Zod refusal, whose message starts with our field name; the rest is Zod's wording, not pinned.
type Want = { status: number; error: string; message?: string; path?: string };
const bad = (message: string): Want => ({ status: 400, error: "standard_statement", message });
const FORBIDDEN: Want = { status: 403, error: "forbidden", message: "insufficient permissions" };
const CONFLICT: Want = { status: 412, error: "standard_state_conflict", message: "state precondition failed" };
const invalidAt = (path: string): Want => ({ status: 400, error: "validation_failed", path });
const LIMIT = bad("registration state limit reached");
/** What a refusal shows: its status and its whole body. */
const refusal = (res: LightMyRequestResponse) => ({ status: res.statusCode, body: res.json() });
/** The refusal expected: exactly `error` and `message`; for Zod, only the field its message starts with. */
const shape = (want: Want) => ({
  status: want.status,
  body: { error: want.error, message: want.message ?? expect.stringMatching(new RegExp("^" + want.path + ": ")) },
});
const etagOf = (body: string) => '"' + createHash("sha1").update(body).digest("hex") + '"';

/** A published course whose external lesson holds the cmi5 fixture (AU masteryScore 0.7); the lesson's ID. */
async function item() {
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
    payload: cmi5Fixture(),
  });
  expect(imported.statusCode, imported.body).toBe(201);
  const published = await ctx.app.inject({
    method: "POST",
    url: `/v1/courses/${course.id}/publish`,
    headers: bearer(owner.token),
    payload: {},
  });
  expect(published.statusCode, published.body).toBe(200);
  return id;
}
/** A launch as the AU sees it: its LRS token from the one-time fetch, actor, activity and endpoint. */
async function launch(id: string) {
  const res = await ctx.app.inject({
    method: "POST",
    url: `/v1/learning-objects/${id}/external/package/launch`,
    headers: bearer(learner.token),
    payload: {},
  });
  expect(res.statusCode, res.body).toBe(200);
  const data = res.json() as { url: string; sessionId: string; registrationId: string; unitId: string };
  const q = new URL(new URL(data.url).searchParams.get("next")!, "http://content.test").searchParams;
  const token = (await ctx.app.inject({ method: "POST", url: q.get("fetch")! })).json()["auth-token"] as string;
  const headers = { authorization: "Basic " + token, "x-experience-api-version": "1.0.3" };
  const actor = JSON.parse(q.get("actor")!);
  return { ...data, item: id, actor, activityId: q.get("activityId")!, endpoint: q.get("endpoint")!, headers };
}
type Launch = Awaited<ReturnType<typeof launch>>;
const fresh = async () => launch(await item());

type Method = "GET" | "PUT" | "POST" | "DELETE";
type Init = { body?: string; type?: string; headers?: Record<string, string>; query?: Record<string, string> };
/** A request to the state route, with this launch's activity, registration and agent unless `query` says else. */
function state(a: Launch, method: Method, stateId?: string, init: Init = {}) {
  const query = new URLSearchParams({
    activityId: a.activityId,
    registration: a.registrationId,
    agent: JSON.stringify(a.actor),
    ...(stateId === undefined ? {} : { stateId }),
    ...init.query,
  });
  const body = init.body === undefined ? {} : { payload: init.body };
  const type = init.body === undefined ? {} : { "content-type": init.type ?? "text/plain" };
  const headers = { ...a.headers, ...type, ...init.headers };
  return ctx.app.inject({ method, url: a.endpoint + "activities/state?" + query, headers, ...body });
}
const json = (body: string) => ({ body, type: "application/json" });
/** Writes a state and checks it was taken. */
async function write(a: Launch, stateId: string, init: Init) {
  const res = await state(a, "PUT", stateId, init);
  expect(res.statusCode, res.body).toBe(204);
  return res;
}
/** Initialized and terminated, as the AU sends them: the session is closed afterwards. */
async function terminate(a: Launch) {
  const context = {
    registration: a.registrationId,
    extensions: { [SESSION_EXT]: a.sessionId },
    contextActivities: { grouping: [{ id: a.unitId }], category: [{ id: CMI5_CATEGORY }] },
  };
  for (const [verb, offset, result] of [
    ["initialized", 1000, undefined],
    ["terminated", 2000, { duration: "PT1S" }],
  ] as const) {
    const statement = {
      id: randomUUID(),
      actor: a.actor,
      verb: { id: "http://adlnet.gov/expapi/verbs/" + verb },
      object: { id: a.activityId, objectType: "Activity" },
      timestamp: new Date(Date.now() + offset).toISOString(),
      context,
      ...(result ? { result } : {}),
    };
    const res = await ctx.app.inject({
      method: "POST",
      url: a.endpoint + "statements",
      headers: a.headers,
      payload: statement,
    });
    expect(res.statusCode, res.body).toBe(200);
  }
}

it("reads the agent before it compares it, and compares activity, registration and account", async () => {
  const a = await fresh();
  const notJson = { agent: "not json" };
  expect(refusal(await state(a, "GET", "bookmark", { query: notJson }))).toEqual(shape(bad("invalid agent")));
  const elsewhere = { ...notJson, activityId: "https://publisher.example/other" };
  expect(refusal(await state(a, "PUT", "bookmark", { query: elsewhere }))).toEqual(shape(bad("invalid agent")));
  const other = { objectType: "Agent", account: { ...a.actor.account, name: "someone-else" } };
  // JSON that is not an object is no agent: a malformed argument, 400 (xAPI 1.0.3, 3.2).
  for (const agent of ["null", "[1]", "5"])
    expect(refusal(await state(a, "GET", "bookmark", { query: { agent } }))).toEqual(shape(bad("invalid agent")));
  const refused: Record<string, string>[] = [
    { agent: JSON.stringify(other) },
    { activityId: "https://publisher.example/other" },
    { registration: randomUUID() },
  ];
  for (const query of refused) expect(refusal(await state(a, "GET", "bookmark", { query }))).toEqual(shape(FORBIDDEN));
  const malformed: [Record<string, string>, string][] = [
    [{ agent: "x".repeat(3001) }, "agent"],
    [{ registration: "nope" }, "registration"],
  ];
  for (const [query, path] of malformed)
    expect(refusal(await state(a, "GET", "bookmark", { query }))).toEqual(shape(invalidAt(path)));
  expect(refusal(await state(a, "GET", ""))).toEqual(shape(invalidAt("stateId")));
  expect(refusal(await state(a, "GET", "x".repeat(201)))).toEqual(shape(invalidAt("stateId")));
  // An abandoned session is refused before its agent is read.
  await launch(a.item);
  expect(refusal(await state(a, "GET", "bookmark", { query: notJson }))).toEqual(shape(FORBIDDEN));
});

it("serves LMS.LaunchData for reading only", async () => {
  const a = await fresh();
  const read = await state(a, "GET", "LMS.LaunchData");
  expect(read.statusCode, read.body).toBe(200);
  expect(read.json()).toEqual({
    launchMode: "Normal",
    moveOn: "CompletedAndPassed",
    contextTemplate: {
      registration: a.registrationId,
      extensions: { [SESSION_EXT]: a.sessionId },
      contextActivities: { grouping: [{ id: a.unitId }] },
    },
    masteryScore: 0.7,
  });
  for (const method of ["PUT", "POST"] as const)
    expect(refusal(await state(a, method, "LMS.LaunchData", json("{}")))).toEqual(shape(FORBIDDEN));
  expect(refusal(await state(a, "DELETE", "LMS.LaunchData"))).toEqual(shape(FORBIDDEN));
});

it("lists the states after LMS.LaunchData and wants a stateId for everything else", async () => {
  const a = await fresh();
  const list = async () => (await state(a, "GET")).json();
  expect(await list()).toEqual(["LMS.LaunchData"]);
  await write(a, "bravo", { body: "b" });
  await write(a, "alpha", { body: "a" });
  expect(await list()).toEqual(["LMS.LaunchData", "alpha", "bravo"]);
  for (const method of ["PUT", "POST"] as const)
    expect(refusal(await state(a, method, undefined, { body: "x" }))).toEqual(shape(bad("stateId required")));
  // The activity is compared before the stateId is asked for.
  const query = { activityId: "https://publisher.example/other" };
  expect(refusal(await state(a, "PUT", undefined, { body: "x", query }))).toEqual(shape(FORBIDDEN));
  const missing = await state(a, "GET", "charlie");
  expect(missing.statusCode).toBe(404);
  expect(missing.body).toBe("");
  const alpha = await state(a, "GET", "alpha");
  expect(alpha.statusCode).toBe(200);
  expect(alpha.body).toBe("a");
  expect(alpha.headers["content-type"]).toBe("text/plain");
  expect(alpha.headers.etag).toBe(etagOf("a"));
  expect(new Date(String(alpha.headers["last-modified"])).toUTCString()).toBe(alpha.headers["last-modified"]);
});

// Without stateId, DELETE removes every state document of the activity, agent and registration (xAPI 1.0.3, 2.3).
it("deletes all of the unit's states in the registration for a DELETE without stateId", async () => {
  const a = await fresh(),
    b = await fresh();
  await write(a, "alpha", { body: "a" });
  await write(a, "bravo", { body: "b" });
  await write(b, "alpha", { body: "kept" });
  // Another activity (another unit), registration or agent is refused before anything is deleted.
  const other = { objectType: "Agent", account: { ...a.actor.account, name: "someone-else" } };
  const foreign: Record<string, string>[] = [
    { activityId: b.activityId },
    { registration: b.registrationId },
    { agent: JSON.stringify(other) },
  ];
  for (const query of foreign)
    expect(refusal(await state(a, "DELETE", undefined, { query }))).toEqual(shape(FORBIDDEN));
  expect((await state(a, "GET")).json()).toEqual(["LMS.LaunchData", "alpha", "bravo"]);
  const deleted = await state(a, "DELETE");
  expect(deleted.statusCode, deleted.body).toBe(204);
  expect(deleted.body).toBe("");
  expect((await state(a, "GET")).json()).toEqual(["LMS.LaunchData"]);
  expect((await state(a, "GET", "LMS.LaunchData")).statusCode).toBe(200);
  expect((await state(b, "GET", "alpha")).body).toBe("kept");
  expect((await state(a, "DELETE")).statusCode).toBe(204);
});

it("keeps a terminated session's states readable and refuses every change, after the stateId check", async () => {
  const a = await fresh();
  await write(a, "alpha", { body: "a" });
  await terminate(a);
  expect(refusal(await state(a, "PUT", undefined, { body: "x" }))).toEqual(shape(bad("stateId required")));
  for (const method of ["PUT", "POST"] as const)
    expect(refusal(await state(a, method, "alpha", { body: "x" }))).toEqual(shape(FORBIDDEN));
  expect(refusal(await state(a, "DELETE", "alpha"))).toEqual(shape(FORBIDDEN));
  expect(refusal(await state(a, "DELETE"))).toEqual(shape(FORBIDDEN));
  const stale = { body: "x", headers: { "if-match": '"stale"' } };
  expect(refusal(await state(a, "PUT", "alpha", stale))).toEqual(shape(FORBIDDEN));
  expect((await state(a, "GET", "alpha")).body).toBe("a");
});

it("answers If-Match and If-None-Match with 412, also on DELETE", async () => {
  const a = await fresh();
  const created = await write(a, "alpha", { body: "one", headers: { "if-none-match": "*" } });
  expect(created.headers.etag).toBe(etagOf("one"));
  expect(created.body).toBe("");
  const ifNone = { body: "two", headers: { "if-none-match": "*" } };
  expect(refusal(await state(a, "PUT", "alpha", ifNone))).toEqual(shape(CONFLICT));
  const stale = { body: "two", headers: { "if-match": '"stale"' } };
  expect(refusal(await state(a, "PUT", "alpha", stale))).toEqual(shape(CONFLICT));
  const absent = { body: "two", headers: { "if-match": etagOf("one") } };
  expect(refusal(await state(a, "PUT", "beta", absent))).toEqual(shape(CONFLICT));
  // The precondition is checked before the content type.
  const long = { ...stale, type: "text/plain;p=" + "a".repeat(188) };
  expect(refusal(await state(a, "PUT", "alpha", long))).toEqual(shape(CONFLICT));
  // If-None-Match counts only as "*" (xAPI 1.0.3, 3.1 names no other value), so a specific ETag there is no condition.
  await write(a, "alpha", { body: "two", headers: { "if-none-match": '"other"' } });
  const updated = await write(a, "alpha", { body: "three", headers: { "if-match": etagOf("two") } });
  expect(updated.headers.etag).toBe(etagOf("three"));
  expect(refusal(await state(a, "DELETE", "alpha", { headers: { "if-match": '"stale"' } }))).toEqual(shape(CONFLICT));
  expect((await state(a, "GET", "alpha")).body).toBe("three");
  const deleted = await state(a, "DELETE", "alpha", { headers: { "if-match": etagOf("three") } });
  expect(deleted.statusCode).toBe(204);
  expect((await state(a, "GET", "alpha")).statusCode).toBe(404);
  expect((await state(a, "DELETE", "never-written")).statusCode).toBe(204);
});

it("takes content types up to 200 characters and merges JSON objects only", async () => {
  const a = await fresh();
  const typed = (length: number) => ({ body: "x", type: "text/plain;p=" + "a".repeat(length - 13) });
  expect(refusal(await state(a, "PUT", "typed", typed(201)))).toEqual(shape(bad("invalid content type")));
  await write(a, "typed", typed(200));
  await write(a, "note", { body: "hello" });
  const merge = (stateId: string, init: Init) => state(a, "POST", stateId, init);
  const notMergeable = shape(bad("only JSON objects can be merged"));
  expect(refusal(await merge("note", json('{"a":1}')))).toEqual(notMergeable);
  await write(a, "doc", json('{"a":1}'));
  expect(refusal(await merge("doc", { body: '{"b":2}', type: "text/plain" }))).toEqual(notMergeable);
  expect(refusal(await merge("doc", json("{")))).toEqual(shape(bad("invalid JSON state")));
  for (const next of ["[1]", "null", "5"])
    expect(refusal(await merge("doc", json(next)))).toEqual(shape(bad("state merge requires objects")));
  await write(a, "list", json("[1]"));
  expect(refusal(await merge("list", json('{"a":1}')))).toEqual(shape(bad("state merge requires objects")));
  // The content type's length is checked before anything is merged.
  const long = { body: '{"b":2}', type: "application/json;p=" + "a".repeat(190) };
  expect(refusal(await merge("doc", long))).toEqual(shape(bad("invalid content type")));
  const merged = await merge("doc", json('{"b":2}'));
  expect(merged.statusCode, merged.body).toBe(204);
  expect(merged.headers.etag).toBe(etagOf('{"a":1,"b":2}'));
  expect((await merge("doc", json('{"a":3}'))).statusCode).toBe(204);
  expect((await state(a, "GET", "doc")).body).toBe('{"a":3,"b":2}');
  // Without a stored state, POST stores the body as it is.
  expect((await merge("fresh", { body: "raw" })).statusCode).toBe(204);
  expect((await state(a, "GET", "fresh")).body).toBe("raw");
});

it("takes 1 MB per state and refuses a merge that grows past it", async () => {
  const a = await fresh();
  const tooLarge = await state(a, "PUT", "big", { body: "a".repeat(MB + 1) });
  expect(tooLarge.statusCode).toBe(413);
  expect(tooLarge.json().error).toBe("FST_ERR_CTP_BODY_TOO_LARGE");
  await write(a, "big", { body: "a".repeat(MB) });
  expect((await state(a, "GET", "big")).body).toHaveLength(MB);
  const first = await write(a, "grown", json(JSON.stringify({ a: "x".repeat(600_000) })));
  const grown = await state(a, "POST", "grown", json(JSON.stringify({ b: "y".repeat(600_000) })));
  expect(refusal(grown)).toEqual(shape(bad("state too large")));
  expect((await state(a, "GET", "grown")).headers.etag).toBe(first.headers.etag);
});

it("keeps at most 200 states per registration, counting new ones only", async () => {
  const a = await fresh();
  await ctx.services.sql`insert into package_states(tenant_id,registration_id,unit_id,state_id,body,content_type,etag)
    select ${owner.user.tenantId}::uuid,${a.registrationId}::uuid,${a.unitId}::text,'s'||g,decode('61','hex'),'text/plain','"x"'
    from generate_series(1,199) g`;
  await write(a, "two-hundredth", { body: "a" });
  expect(refusal(await state(a, "PUT", "one-too-many", { body: "a" }))).toEqual(shape(LIMIT));
  await write(a, "two-hundredth", { body: "b" });
  await write(a, "s1", { body: "c" });
  expect((await state(a, "GET", "one-too-many")).statusCode).toBe(404);
});

it("keeps at most 10 MB of state per registration, counting a replaced state's old size out", async () => {
  const a = await fresh();
  await ctx.services.sql`insert into package_states(tenant_id,registration_id,unit_id,state_id,body,content_type,etag)
    values(${owner.user.tenantId},${a.registrationId},${a.unitId},'big',convert_to(repeat('a',10485759),'UTF8'),
    'text/plain','"x"')`;
  await write(a, "small", { body: "a" });
  expect(refusal(await state(a, "PUT", "other", { body: "a" }))).toEqual(shape(LIMIT));
  await write(a, "small", { body: "b" });
  expect(refusal(await state(a, "PUT", "small", { body: "bb" }))).toEqual(shape(LIMIT));
  expect((await state(a, "GET", "small")).body).toBe("b");
  // A POST of a new state is held to the same limit.
  expect(refusal(await state(a, "POST", "other", { body: "a" }))).toEqual(shape(LIMIT));
});
