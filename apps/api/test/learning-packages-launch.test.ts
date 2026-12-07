/**
 * Pinning tests for launching a learning package and reading its LRS (learning-standards/runtime.ts): the launch
 * answer, the one-time fetch ticket, GET statements paging, the xAPI version check, relaunch and no content host,
 * and the refusals of import and launch (runtime.ts and access.ts).
 */
import { randomUUID } from "node:crypto";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, expect, it } from "vitest";
import { CMI5_CATEGORY, SESSION_EXT } from "../src/interop/cmi5.js";
import { zip } from "../src/interop/zip.js";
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

const VERB = "http://adlnet.gov/expapi/verbs/";
const EXT = "https://w3id.org/xapi/cmi5/context/extensions/";
const ABANDONED = "https://w3id.org/xapi/adl/verbs/abandoned";
const AU = "https://publisher.example/au";
// `path`: a Zod refusal, whose message starts with our field name; the rest is Zod's wording, not pinned.
type Want = { status: number; error: string; message?: string; path?: string };
const FORBIDDEN: Want = { status: 403, error: "forbidden", message: "insufficient permissions" };
const VERSION: Want = { status: 400, error: "standard_version", message: "use xAPI 1.0.3" };
const AUTH: Want = { status: 401, error: "standard_auth", message: "invalid or expired learning session" };
const UNAVAILABLE: Want = { status: 409, error: "scorm_unavailable", message: "content server is not configured" };
const invalidAt = (path: string): Want => ({ status: 400, error: "validation_failed", path });
const notFound = (what: string): Want => ({ status: 404, error: "not_found", message: what + " not found" });
/** What a refusal shows: its status and its whole body. */
const refusal = (res: LightMyRequestResponse) => ({ status: res.statusCode, body: res.json() });
/** The refusal expected: exactly `error` and `message`; for Zod, only the field its message starts with. */
const shape = (want: Want) => ({
  status: want.status,
  body: { error: want.error, message: want.message ?? expect.stringMatching(new RegExp("^" + want.path + ": ")) },
});

/** A course with a video and an external lesson holding a package of the kind (none: null), published or not. */
async function item(kind: "cmi5" | "xapi" | null, publish = true) {
  const { course, module, lo: video } = await draftCourse(ctx.app, owner.token, "Package course");
  const created = await ctx.app.inject({
    method: "POST",
    url: `/v1/modules/${module.id}/learning-objects`,
    headers: bearer(owner.token),
    payload: { type: "external", title: "Package" },
  });
  const id = created.json().learningObject.id as string;
  const imported = kind ? await importInto(id, kind === "cmi5" ? cmi5Fixture() : xapiFixture()) : undefined;
  expect(imported?.statusCode ?? 201, imported?.body).toBe(201);
  const published = publish
    ? await ctx.app.inject({
        method: "POST",
        url: `/v1/courses/${course.id}/publish`,
        headers: bearer(owner.token),
        payload: {},
      })
    : undefined;
  expect(published?.statusCode ?? 200, published?.body).toBe(200);
  return { id, courseId: course.id as string, videoId: video.id as string };
}
const importInto = (id: string, payload: Buffer | object, type = "application/zip") =>
  ctx.app.inject({
    method: "POST",
    url: `/v1/learning-objects/${id}/external/package`,
    headers: { ...bearer(owner.token), "content-type": type },
    payload,
  });
const launchOf = (id: string, payload: object = {}, token = learner.token) =>
  ctx.app.inject({
    method: "POST",
    url: `/v1/learning-objects/${id}/external/package/launch`,
    headers: bearer(token),
    payload,
  });
/** A launch as the package sees it; with `redeem`, the cmi5 fetch ticket is spent for the LRS token. */
async function launch(id: string, redeem = true) {
  const res = await launchOf(id);
  expect(res.statusCode, res.body).toBe(200);
  const data = res.json() as { url: string; sessionId: string; registrationId: string; unitId: string };
  const entry = new URL(data.url),
    url = new URL(entry.searchParams.get("next")! + entry.hash, "http://content.test");
  const q = url.hash ? new URLSearchParams(url.hash.slice(1)) : url.searchParams;
  const fetchUrl = q.get("fetch");
  const token: string = !fetchUrl
    ? q.get("auth")!.slice(6)
    : redeem
      ? (await ctx.app.inject({ method: "POST", url: fetchUrl })).json()["auth-token"]
      : "";
  const headers = { authorization: "Basic " + token, "x-experience-api-version": "1.0.3" };
  const actor = JSON.parse(q.get("actor")!);
  return { ...data, q, fetchUrl, actor, activityId: q.get("activityId")!, endpoint: q.get("endpoint")!, headers };
}
type Launch = Awaited<ReturnType<typeof launch>>;
const read = (a: Launch, query = "", headers: Record<string, string> = a.headers) =>
  ctx.app.inject({ url: a.endpoint + "statements" + query, headers });
const write = (a: Launch, payload: unknown) =>
  ctx.app.inject({ method: "POST", url: a.endpoint + "statements", headers: a.headers, payload: payload as object });
/** A Tin Can statement of this launch's activity and registration. */
const tinCan = (a: Launch, id: string) => ({
  id,
  actor: a.actor,
  verb: { id: VERB + "experienced" },
  object: { id: a.activityId, objectType: "Activity" },
  context: { registration: a.registrationId },
  timestamp: new Date(Date.now() + 1000).toISOString(),
});
type Stored = { id: string; verb: { id: string }; context: { extensions?: Record<string, unknown> } };

it("answers a launch with its session, registration, units and the way back; another unit is 404", async () => {
  const lesson = await item("cmi5");
  const res = await launchOf(lesson.id, { unitId: AU });
  expect(res.statusCode, res.body).toBe(200);
  expect(res.json()).toEqual({
    url: expect.stringMatching(/^http:\/\/content\.test\/scorm\/media-session\?ticket=/),
    sessionId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    registrationId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    kind: "cmi5",
    units: [{ id: AU, title: "Unit" }],
    unitId: AU,
    returnUrl: ctx.config.webUrl + "/learn/" + lesson.courseId + "/" + lesson.id,
  });
  const other = await launchOf(lesson.id, { unitId: "https://publisher.example/other" });
  expect(refusal(other)).toEqual(shape(notFound("unit")));
  expect(refusal(await launchOf(lesson.id, { unitId: "x".repeat(2001) }))).toEqual(shape(invalidAt("unitId")));
});

it("gives a cmi5 AU a fetch URL whose token comes out once, and a Tin Can package its token in the URL", async () => {
  const a = await launch((await item("cmi5")).id, false);
  expect(a.q.get("auth")).toBeNull();
  const first = await ctx.app.inject({ method: "POST", url: a.fetchUrl! });
  expect(first.statusCode, first.body).toBe(200);
  const token = first.json()["auth-token"] as string;
  expect(Buffer.from(token, "base64").toString()).toMatch(new RegExp("^" + a.sessionId + ":[\\w-]{43}$"));
  expect(first.headers["access-control-allow-origin"]).toBe("*");
  expect(first.headers["x-experience-api-version"]).toBe("1.0.3");
  // cmi5 8.2.1 and 8.2.3: a used or unknown ticket answers 200 with error-code "1" in the body, not an HTTP error.
  const spent = { "error-code": "1", "error-text": "Already used or expired" };
  const again = await ctx.app.inject({ method: "POST", url: a.fetchUrl! });
  expect(again.statusCode).toBe(200);
  expect(again.json()).toEqual(spent);
  const never = await ctx.app.inject({ method: "POST", url: a.fetchUrl!.replace(/[^/]+$/, "x".repeat(43)) });
  expect(never.statusCode).toBe(200);
  expect(never.json()).toEqual(spent);
  for (const ticket of ["x".repeat(29), "x".repeat(101)]) {
    const res = await ctx.app.inject({ method: "POST", url: a.fetchUrl!.replace(/[^/]+$/, ticket) });
    expect(refusal(res)).toEqual(shape(invalidAt("ticket")));
  }
  const about = await ctx.app.inject({
    url: a.endpoint + "about",
    headers: { ...a.headers, authorization: "Basic " + token },
  });
  expect(about.json()).toEqual({ version: ["1.0.3"] });
  const t = await launch((await item("xapi")).id);
  expect(t.fetchUrl).toBeNull();
  expect(t.q.get("auth")).toMatch(/^Basic [A-Za-z0-9+/=]+$/);
});

it("pages GET statements by limit and offset, with a more link and the consistent-through time", async () => {
  const a = await launch((await item("xapi")).id);
  const ids = [randomUUID(), randomUUID(), randomUUID()].sort();
  const sent = ids.map((id) => tinCan(a, id));
  const posted = await write(a, sent);
  expect(posted.json()).toEqual(ids);
  expect(posted.headers["x-experience-api-consistent-through"]).toBeUndefined();
  const before = Date.now();
  const page = await read(a, "?limit=2");
  expect(page.statusCode, page.body).toBe(200);
  const through = String(page.headers["x-experience-api-consistent-through"]);
  expect(new Date(through).toISOString()).toBe(through);
  expect(Date.parse(through)).toBeGreaterThanOrEqual(before);
  expect(Date.parse(through)).toBeLessThanOrEqual(Date.now());
  // One batch is stored at one time: the statements come in the order of their IDs.
  expect(page.json()).toEqual({
    statements: [sent[0], sent[1]].map((s) => ({ ...s, stored: expect.any(String) })),
    more: a.endpoint + "statements?limit=2&offset=2",
  });
  const rest = (await read(a, "?limit=2&offset=2")).json();
  expect(rest.statements.map((s: Stored) => s.id)).toEqual([ids[2]]);
  expect(rest.more).toBe("");
  for (const query of ["", "?limit=3"]) {
    const all = (await read(a, query)).json();
    expect(all.statements.map((s: Stored) => s.id)).toEqual(ids);
    expect(all.more).toBe("");
  }
  for (const [query, path] of [
    ["?limit=0", "limit"],
    ["?limit=101", "limit"],
    ["?offset=-1", "offset"],
  ] as const)
    expect(refusal(await read(a, query))).toEqual(shape(invalidAt(path)));
});

it("finds one statement by statementId, within the session's registration only", async () => {
  const a = await launch((await item("xapi")).id);
  const s = tinCan(a, randomUUID());
  expect((await write(a, s)).statusCode).toBe(200);
  const found = await read(a, "?statementId=" + s.id);
  expect(found.statusCode, found.body).toBe(200);
  expect(found.json()).toEqual({ ...s, stored: expect.any(String) });
  expect(new Date(found.json().stored).toISOString()).toBe(found.json().stored);
  expect(found.headers["x-experience-api-consistent-through"]).toEqual(expect.any(String));
  expect(refusal(await read(a, "?statementId=" + randomUUID()))).toEqual(shape(notFound("statement")));
  const b = await launch((await item("xapi")).id);
  expect(refusal(await read(b, "?statementId=" + s.id))).toEqual(shape(notFound("statement")));
  expect(refusal(await read(a, "?statementId=nope"))).toEqual(shape(invalidAt("statementId")));
});

it("speaks xAPI 1.0.3 only, and checks the session before the version", async () => {
  const a = await launch((await item("xapi")).id);
  const state =
    a.endpoint +
    "activities/state?" +
    new URLSearchParams({ activityId: a.activityId, registration: a.registrationId, agent: JSON.stringify(a.actor) });
  for (const headers of [
    { ...a.headers, "x-experience-api-version": "1.0.2" },
    { authorization: a.headers.authorization },
  ]) {
    expect(refusal(await read(a, "", headers))).toEqual(shape(VERSION));
    expect(refusal(await read(a, "?limit=0", headers))).toEqual(shape(VERSION));
    const posted = await ctx.app.inject({ method: "POST", url: a.endpoint + "statements", headers, payload: [] });
    expect(refusal(posted)).toEqual(shape(VERSION));
    expect(refusal(await ctx.app.inject({ url: state, headers }))).toEqual(shape(VERSION));
  }
  // The about resource is open (xAPI 1.0.3, 2.8): without a token, with an unknown one or another version, the same.
  const unknown = { authorization: "Basic dW5rbm93bg==", "x-experience-api-version": "1.0.2" };
  expect(refusal(await read(a, "", unknown))).toEqual(shape(AUTH));
  for (const headers of [{}, unknown, { ...a.headers, "x-experience-api-version": "1.0.2" }, a.headers]) {
    const about = await ctx.app.inject({ url: a.endpoint + "about", headers });
    expect(about.statusCode).toBe(200);
    expect(about.json()).toEqual({ version: ["1.0.3"] });
    expect(about.headers["x-experience-api-version"]).toBe("1.0.3");
  }
});

it("is off without a content host: scorm_unavailable on import and launch, after their own checks", async () => {
  const off = await createTestApp({ scorm: { contentUrl: null } });
  try {
    const admin = await signup(off.app);
    const call = (url: string, payload: object | Buffer, type = "application/json") =>
      off.app.inject({ method: "POST", url, headers: { ...bearer(admin.token), "content-type": type }, payload });
    const id = randomUUID();
    expect(refusal(await call(`/v1/learning-objects/${id}/external/package/launch`, {}))).toEqual(shape(UNAVAILABLE));
    const archive = cmi5Fixture();
    expect(refusal(await call(`/v1/learning-objects/${id}/external/package`, archive, "application/zip"))).toEqual(
      shape(UNAVAILABLE),
    );
    // Import asks for the content host before it reads the lesson's ID; launch reads its ID and body first.
    const malformed = await call("/v1/learning-objects/nope/external/package", archive, "application/zip");
    expect(refusal(malformed)).toEqual(shape(UNAVAILABLE));
    expect(refusal(await call("/v1/learning-objects/nope/external/package/launch", {}))).toEqual(
      shape(invalidAt("id")),
    );
    const long = { unitId: "x".repeat(2001) };
    expect(refusal(await call(`/v1/learning-objects/${id}/external/package/launch`, long))).toEqual(
      shape(invalidAt("unitId")),
    );
  } finally {
    await off.close();
  }
});

it("records an abandoned statement for the cmi5 session a relaunch leaves", async () => {
  const lesson = await item("cmi5");
  const a = await launch(lesson.id);
  const [session] = await ctx.services.sql<{ at: Date }[]>`select created_at as at from package_sessions
    where id=${a.sessionId}`;
  const init = {
    id: randomUUID(),
    actor: a.actor,
    verb: { id: VERB + "initialized" },
    object: { id: a.activityId, objectType: "Activity" },
    timestamp: new Date(session!.at.getTime() + 5000).toISOString(),
    context: {
      registration: a.registrationId,
      extensions: { [SESSION_EXT]: a.sessionId },
      contextActivities: { grouping: [{ id: AU }], category: [{ id: CMI5_CATEGORY }] },
    },
  };
  expect((await write(a, init)).statusCode).toBe(200);
  const b = await launch(lesson.id);
  expect(b.registrationId).toBe(a.registrationId);
  expect(b.sessionId).not.toBe(a.sessionId);
  const all = (await read(b)).json().statements as Stored[];
  const sessionOf = (s: Stored) => s.context.extensions?.[SESSION_EXT];
  expect(all.filter((s) => s.verb.id === ABANDONED)).toEqual([
    {
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      actor: a.actor,
      verb: { id: ABANDONED },
      object: { objectType: "Activity", id: a.activityId },
      context: {
        registration: a.registrationId,
        extensions: { [SESSION_EXT]: a.sessionId },
        contextActivities: { grouping: [{ id: AU }], category: [{ id: CMI5_CATEGORY }] },
      },
      result: { duration: "PT5S" },
      timestamp: expect.any(String),
      stored: expect.any(String),
    },
  ]);
  const launched = all.find((s) => s.verb.id === VERB + "launched" && sessionOf(s) === b.sessionId);
  expect(launched?.context.extensions).toEqual({
    [SESSION_EXT]: b.sessionId,
    [EXT + "launchmode"]: "Normal",
    [EXT + "moveon"]: "CompletedAndPassed",
    [EXT + "masteryscore"]: 0.7,
  });
  const [gone] = await ctx.services.sql<{ gone: boolean }[]>`select abandoned_at is not null as gone
    from package_sessions where id=${a.sessionId}`;
  expect(gone!.gone).toBe(true);
  expect(refusal(await write(a, { ...init, id: randomUUID() }))).toEqual(shape(FORBIDDEN));
  expect(refusal(await read(a))).toEqual(shape(FORBIDDEN));
  // The about resource needs no token, so an abandoned session's changes nothing there.
  expect((await ctx.app.inject({ url: a.endpoint + "about", headers: a.headers })).statusCode).toBe(200);
  // A session without statements is abandoned with its age so far.
  const c = await launch(lesson.id);
  const later = (await read(c)).json().statements as (Stored & { result: { duration: string } })[];
  const ofB = later.filter((s) => s.verb.id === ABANDONED && sessionOf(s) === b.sessionId);
  expect(ofB).toHaveLength(1);
  expect(ofB[0]!.result.duration).toMatch(/^PT\d+S$/);
});

it("abandons a Tin Can session on relaunch without a statement for it", async () => {
  const lesson = await item("xapi");
  const a = await launch(lesson.id);
  const b = await launch(lesson.id);
  expect(b.registrationId).toBe(a.registrationId);
  expect((await read(b)).json()).toEqual({ statements: [], more: "" });
  const [gone] = await ctx.services.sql<{ gone: boolean }[]>`select abandoned_at is not null as gone
    from package_sessions where id=${a.sessionId}`;
  expect(gone!.gone).toBe(true);
  expect(refusal(await read(a))).toEqual(shape(FORBIDDEN));
});

it("refuses an import that is no archive or no package, after it found the external lesson", async () => {
  const lesson = await item(null);
  const asPackage = (message: string): Want => ({ status: 400, error: "standard_package", message });
  const archive = shape({ status: 400, error: "standard_statement", message: "send a ZIP or H5P archive" });
  expect(refusal(await importInto(lesson.id, {}, "application/json"))).toEqual(archive);
  expect(refusal(await importInto(lesson.id, Buffer.from("not a zip")))).toEqual(shape(asPackage("not a ZIP archive")));
  const noManifest = zip([{ name: "a.txt", data: "x" }]);
  expect(refusal(await importInto(lesson.id, noManifest))).toEqual(
    shape(asPackage("provide exactly one cmi5.xml, tincan.xml or h5p.json at archive root")),
  );
  // A manifest value Zod refuses: its message is Zod's, under our code.
  const xml = `<courseStructure xmlns="https://w3id.org/xapi/profiles/cmi5/v1/CourseStructure.xsd">
    <course id="https://publisher.example/course"><title><langstring lang="en">P</langstring></title></course>
    <au id="https://publisher.example/au" moveOn="Bogus"><title><langstring lang="en">U</langstring></title>
    <url>lesson.html</url></au></courseStructure>`;
  const bogus = zip([
    { name: "cmi5.xml", data: xml },
    { name: "lesson.html", data: "<p>x</p>" },
  ]);
  const refused = refusal(await importInto(lesson.id, bogus));
  expect(refused).toEqual({ status: 400, body: { error: "standard_package", message: expect.any(String) } });
  expect(refusal(await importInto(lesson.videoId, {}, "application/json"))).toEqual(
    shape(notFound("external learning item")),
  );
  expect(refusal(await importInto(randomUUID(), {}, "application/json"))).toEqual(shape(notFound("learning object")));
});

it("refuses a launch without a package, of another kind of lesson, and before the course was published", async () => {
  const empty = await item(null);
  expect(refusal(await launchOf(empty.id))).toEqual(shape(notFound("learning package")));
  expect(refusal(await launchOf(empty.videoId))).toEqual(shape(notFound("external learning item")));
  const draft = await item("cmi5", false);
  const message = "publish the course before launching external content";
  expect(refusal(await launchOf(draft.id, {}, owner.token))).toEqual(
    shape({ status: 409, error: "standard_publish", message }),
  );
});
