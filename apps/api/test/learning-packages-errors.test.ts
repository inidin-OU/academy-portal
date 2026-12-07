/**
 * Pinning tests for the package LRS's statement checks (learning-standards/runtime.ts): every refusal of
 * POST and PUT .../xapi/statements with its status, code and text, and which check wins where two could fire.
 * The 409 standard_publish of access.ts's versionNow is not among them: a launch already needed a course version,
 * and an existing version is what that function falls back to.
 */
import { randomUUID } from "node:crypto";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, expect, it } from "vitest";
import { CMI5_CATEGORY, SESSION_EXT } from "../src/interop/cmi5.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { cmi5Fixture, openProgramRound, xapiFixture } from "./learning-package-fixtures.js";

type Org = { owner: Awaited<ReturnType<typeof signup>>; learner: Awaited<ReturnType<typeof addUser>> };
type Kind = "cmi5" | "xapi";
let ctx: TestContext, home: Org;
beforeAll(async () => {
  ctx = await createTestApp({ scorm: { contentUrl: "http://content.test" } });
  home = await org();
});
afterAll(async () => {
  await ctx.close();
});

/** The texts of runtime.ts's refusals, character for character. */
const M = {
  auth: "invalid or expired learning session",
  version: "use xAPI 1.0.3",
  batch: "invalid statement batch",
  mismatch: "statement ID mismatch",
  differs: "statement ID already has different data",
  // Only a race inside one organisation reaches it: the organisation's lock serialises statement writes.
  inUse: "statement ID is already in use",
  forbidden: "insufficient permissions",
  changed: "the learning content changed; start it again",
  sequence: "statement timestamp is outside the session sequence",
  context: "cmi5 context does not match launch data",
  first: "cmi5 initialized must be first",
  verb: "invalid or duplicate cmi5 defined verb",
  duration: "cmi5 result requires duration",
  contradicts: "cmi5 result contradicts verb",
  property: "cmi5 result property is not permitted for this verb",
  outcome: "duplicate cmi5 registration outcome",
  mastery: "result contradicts mastery score",
  attachments: "attachments are not supported by the package LRS",
};
// `path`: a Zod refusal, whose message starts with our field name; the rest is Zod's wording, not pinned.
type Want = { status: number; error: string; message?: string; path?: string };
const bad = (message: string): Want => ({ status: 400, error: "standard_statement", message });
const AUTH: Want = { status: 401, error: "standard_auth", message: M.auth };
const VERSION: Want = { status: 400, error: "standard_version", message: M.version };
const invalidAt = (path: string): Want => ({ status: 400, error: "validation_failed", path });
const FORBIDDEN: Want = { status: 403, error: "forbidden", message: M.forbidden };
const CHANGED: Want = { status: 409, error: "standard_changed", message: M.changed };
const DIFFERS: Want = { status: 409, error: "standard_statement_conflict", message: M.differs };

async function org(): Promise<Org> {
  const owner = await signup(ctx.app);
  return { owner, learner: await addUser(ctx.app, owner, "student") };
}
async function importPackage(o: Org, id: string, archive: ReturnType<typeof cmi5Fixture>) {
  const imported = await ctx.app.inject({
    method: "POST",
    url: `/v1/learning-objects/${id}/external/package`,
    headers: { ...bearer(o.owner.token), "content-type": "application/zip" },
    payload: archive,
  });
  expect(imported.statusCode, imported.body).toBe(201);
}
/** A published course whose external lesson holds a package of the kind; the lesson's ID. */
async function item(o: Org, kind: Kind) {
  const { course, module } = await draftCourse(ctx.app, o.owner.token, "Package course");
  const created = await ctx.app.inject({
    method: "POST",
    url: `/v1/modules/${module.id}/learning-objects`,
    headers: bearer(o.owner.token),
    payload: { type: "external", title: "Package" },
  });
  const id = created.json().learningObject.id as string;
  await importPackage(o, id, kind === "cmi5" ? cmi5Fixture() : xapiFixture());
  const published = await ctx.app.inject({
    method: "POST",
    url: `/v1/courses/${course.id}/publish`,
    headers: bearer(o.owner.token),
    payload: {},
  });
  expect(published.statusCode, published.body).toBeLessThan(300);
  return id;
}
/** A launch as the package sees it: its LRS token (cmi5 fetches it once), actor, activity and endpoint. */
async function launch(o: Org, id: string) {
  const res = await ctx.app.inject({
    method: "POST",
    url: `/v1/learning-objects/${id}/external/package/launch`,
    headers: bearer(o.learner.token),
    payload: {},
  });
  expect(res.statusCode, res.body).toBe(200);
  const data = res.json() as { url: string; sessionId: string; registrationId: string; unitId: string };
  const entry = new URL(data.url),
    url = new URL(entry.searchParams.get("next")! + entry.hash, "http://content.test");
  const q = url.hash ? new URLSearchParams(url.hash.slice(1)) : url.searchParams;
  const fetchUrl = q.get("fetch");
  const token: string = fetchUrl
    ? (await ctx.app.inject({ method: "POST", url: fetchUrl })).json()["auth-token"]
    : q.get("auth")!.slice(6);
  const headers = { authorization: "Basic " + token, "x-experience-api-version": "1.0.3" };
  const actor = JSON.parse(q.get("actor")!);
  return { ...data, o, item: id, actor, activityId: q.get("activityId")!, endpoint: q.get("endpoint")!, headers };
}
type Launch = Awaited<ReturnType<typeof launch>>;
const relaunch = (a: Launch) => launch(a.o, a.item);

// One lesson per kind for the rows that leave the registration's progress alone; each row launches afresh.
const shared = new Map<Kind, string>();
async function lesson(kind: Kind, own: boolean) {
  if (own) return item(home, kind);
  if (!shared.has(kind)) shared.set(kind, await item(home, kind));
  return shared.get(kind)!;
}

const VERB = "http://adlnet.gov/expapi/verbs/";
const OTHER = "https://publisher.example/other";
const STRANGER = { objectType: "Agent", account: { homePage: "https://evil.example", name: "other" } };
const LONG_AGO = "2000-01-01T00:00:00.000Z";
const CMI5 = [{ id: CMI5_CATEGORY }];
const RESULT: Record<string, object> = {
  completed: { completion: true, duration: "PT1S" },
  passed: { success: true, score: { scaled: 0.8 }, duration: "PT1S" },
  failed: { success: false, duration: "PT1S" },
  terminated: { duration: "PT1S" },
};
let last = 0;
/** Strictly rising timestamps a second ahead of now: inside every session's sequence. */
function tick() {
  last = Math.max(Date.now() + 1000, last + 1);
  return new Date(last).toISOString();
}
const ahead = () => new Date(Date.now() + 10 * 60_000).toISOString();
function context(a: Launch, category?: object[], session = a.sessionId) {
  const activities = { grouping: [{ id: a.unitId }], ...(category ? { category } : {}) };
  return { registration: a.registrationId, extensions: { [SESSION_EXT]: session }, contextActivities: activities };
}
/** A statement as a cmi5 AU sends it, with the cmi5 category; `extras` replaces whole top-level parts. */
function cmi(a: Launch, name: string, extras: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    actor: a.actor,
    verb: { id: VERB + name },
    object: { id: a.activityId, objectType: "Activity" },
    timestamp: tick(),
    context: context(a, CMI5),
    ...(RESULT[name] ? { result: RESULT[name] } : {}),
    ...extras,
  };
}
/** A statement outside the cmi5 profile: no cmi5 category. */
const plain = (a: Launch, name: string, extras: Record<string, unknown> = {}) =>
  cmi(a, name, { context: context(a), ...extras });
const without = (value: object, key: string) => Object.fromEntries(Object.entries(value).filter(([k]) => k !== key));
const post = (a: Launch, payload: unknown, query = "", headers: Record<string, string> = a.headers) =>
  ctx.app.inject({ method: "POST", url: a.endpoint + "statements" + query, headers, payload: payload as object });
const put = (a: Launch, payload: unknown, query = "") =>
  ctx.app.inject({
    method: "PUT",
    url: a.endpoint + "statements" + query,
    headers: a.headers,
    payload: payload as object,
  });
const withId = () => "?statementId=" + randomUUID();
async function ok(a: Launch, ...sent: unknown[]) {
  for (const value of sent) {
    const res = await post(a, value);
    expect(res.statusCode, res.body).toBe(200);
  }
}
const begun = (a: Launch) => ok(a, cmi(a, "initialized"));
/** What a refusal shows: its status and its whole body. */
const refusal = (res: LightMyRequestResponse) => ({ status: res.statusCode, body: res.json() });
/** The refusal expected: exactly `error` and `message`; for Zod, only the field its message starts with. */
const shape = (want: Want) => ({
  status: want.status,
  body: { error: want.error, message: want.message ?? expect.stringMatching(new RegExp("^" + want.path + ": ")) },
});
type Run = (a: Launch) => Promise<LightMyRequestResponse>;
/** Runs `first`, then the request `next` builds: statements built after `first` get later timestamps. */
async function after(first: Promise<unknown>, next: () => Promise<LightMyRequestResponse>) {
  await first;
  return next();
}
const init = (a: Launch, extras: Record<string, unknown> = {}) => cmi(a, "initialized", extras);
const done = (a: Launch, verb: string) => ok(a, init(a), cmi(a, verb));
/** Initialized and `first` in this session, then `next` in a new session of the same registration. */
async function later(a: Launch, first: string, next: (b: Launch) => Promise<LightMyRequestResponse>) {
  await done(a, first);
  const b = await relaunch(a);
  await begun(b);
  return next(b);
}
/** An initialized statement stored in the session; returned to be sent again. */
async function stored(a: Launch) {
  const s = init(a);
  await ok(a, s);
  return s;
}
/** Initialized and terminated stored in the session; the terminated statement returned. */
async function closed(a: Launch) {
  const start = init(a),
    end = cmi(a, "terminated");
  await ok(a, start, end);
  return end;
}
const ver = (a: Launch, version: string) => ({ ...a.headers, "x-experience-api-version": version });
const many = (a: Launch) => Array.from({ length: 101 }, () => init(a));
const replaced = (a: Launch) => importPackage(a.o, a.item, xapiFixture());
const bare = (a: Launch, name: string) => without(plain(a, name), "id");
const before = (iso: string) => new Date(Date.parse(iso) - 1).toISOString();
const elsewhere = (a: Launch, extras: Record<string, unknown> = {}) =>
  init(a, { context: { ...context(a, CMI5), registration: randomUUID() }, ...extras });
const UNKNOWN = "Basic dW5rbm93bg==";
const CHANGE = { id: "https://evil.example/changed" };
const LOW = { success: true, score: { scaled: 0.1 }, duration: "PT1S" };
const OWN = { own: true },
  XAPI = { kind: "xapi" as const };
type Row = { name: string; want: Want; run: Run; kind?: Kind; own?: boolean };
const r = (want: Want, name: string, run: Run, options: { kind?: Kind; own?: boolean } = {}): Row => ({
  want,
  name,
  run,
  ...options,
});

/** Session, version and batch: checked before the database is asked anything. */
const REQUEST_ROWS: Row[] = [
  r(AUTH, "no Authorization header", (a) => post(a, init(a), "", { "x-experience-api-version": "1.0.3" })),
  r(AUTH, "a token no launch issued", (a) => post(a, init(a), "", { ...a.headers, authorization: UNKNOWN })),
  r(AUTH, "a Bearer token", (a) => post(a, init(a), "", { ...a.headers, authorization: "Bearer x" })),
  r(VERSION, "no xAPI version", (a) => post(a, init(a), "", { authorization: a.headers.authorization })),
  r(VERSION, "xAPI version 1.0.0", (a) => post(a, init(a), "", ver(a, "1.0.0"))),
  r(AUTH, "order: unknown token, wrong version", (a) =>
    post(a, init(a), "", { ...ver(a, "1.0.0"), authorization: UNKNOWN }),
  ),
  r(bad(M.batch), "an empty batch", (a) => post(a, [])),
  r(bad(M.batch), "a batch of 101", (a) => post(a, many(a))),
  r(bad(M.batch), "PUT without statementId", (a) => put(a, init(a))),
  r(bad(M.batch), "PUT of two statements", (a) => put(a, [init(a), init(a)], withId())),
  // A statementId names one statement (xAPI 1.0.3, 2.1.1): a POST may not give it to a whole batch.
  r(bad(M.batch), "POST of two statements without IDs, one statementId", (a) =>
    post(a, [bare(a, "a"), bare(a, "b")], withId()),
  ),
  r(VERSION, "order: wrong version, empty batch", (a) => post(a, [], "", ver(a, "1.0.0"))),
  r(invalidAt("statementId"), "order: malformed statementId, empty batch", (a) => post(a, [], "?statementId=nope")),
  r(bad(M.batch), "order: empty batch on an abandoned session", (a) => after(relaunch(a), () => post(a, []))),
];
/** The session's scope, then the statement's shape, its ID and a stored statement under that ID. */
const SCOPE_ROWS: Row[] = [
  r(FORBIDDEN, "a session a later launch abandoned", (a) => after(relaunch(a), () => post(a, init(a)))),
  r(FORBIDDEN, "order: unreadable statement, abandoned session", (a) => after(relaunch(a), () => post(a, {}))),
  r(CHANGED, "a lesson whose package was replaced", (a) => after(replaced(a), () => post(a, init(a))), OWN),
  r(CHANGED, "order: unreadable statement, package replaced", (a) => after(replaced(a), () => post(a, {})), OWN),
  r(invalidAt("actor"), "a statement without actor, verb and object", (a) => post(a, { id: randomUUID() })),
  r(bad(M.mismatch), "PUT whose statement ID differs from statementId", (a) => put(a, init(a), withId())),
  r(bad(M.mismatch), "POST whose statement ID differs from statementId", (a) => post(a, init(a), withId())),
  r(invalidAt("actor"), "order: unreadable statement, differing ID", (a) => put(a, { id: randomUUID() }, withId())),
  r(DIFFERS, "a stored statement ID with different data", async (a) => post(a, { ...(await stored(a)), verb: CHANGE })),
  // The actor and registration are checked before a stored statement is compared (owner, 04.12.).
  r(FORBIDDEN, "order: a stored ID with another actor", async (a) =>
    post(a, { ...(await stored(a)), actor: STRANGER }),
  ),
  r(FORBIDDEN, "order: a stored ID with another registration", async (a) => {
    const kept = await stored(a);
    return post(a, { ...kept, context: { ...kept.context, registration: randomUUID() } });
  }),
  r(bad(M.mismatch), "order: a stored ID, differing statementId", async (a) =>
    put(a, { ...(await stored(a)), verb: CHANGE }, withId()),
  ),
  r(DIFFERS, "order: different data under a stored ID after terminated", async (a) =>
    post(a, { ...(await closed(a)), result: { duration: "PT2S" } }),
  ),
];
/** The closed session, the actor, the registration and the timestamp, in this order. */
const SESSION_ROWS: Row[] = [
  r(FORBIDDEN, "a statement after terminated", (a) => after(closed(a), () => post(a, plain(a, "experienced")))),
  r(FORBIDDEN, "another actor", (a) => post(a, init(a, { actor: STRANGER }))),
  r(FORBIDDEN, "another registration", (a) => post(a, elsewhere(a))),
  r(FORBIDDEN, "no registration", (a) => post(a, init(a, { context: without(context(a, CMI5), "registration") }))),
  r(FORBIDDEN, "order: a future timestamp after terminated", (a) =>
    after(closed(a), () => post(a, plain(a, "experienced", { timestamp: ahead() }))),
  ),
  r(FORBIDDEN, "order: another actor, old timestamp", (a) =>
    post(a, init(a, { actor: STRANGER, timestamp: LONG_AGO })),
  ),
  r(FORBIDDEN, "order: another registration, old timestamp", (a) => post(a, elsewhere(a, { timestamp: LONG_AGO }))),
  r(bad(M.sequence), "a timestamp ten minutes ahead", (a) => post(a, init(a, { timestamp: ahead() }))),
  r(bad(M.sequence), "a timestamp before the session", (a) => post(a, init(a, { timestamp: LONG_AGO }))),
  r(bad(M.sequence), "a timestamp before the session's last statement", async (a) =>
    post(a, plain(a, "experienced", { timestamp: before((await stored(a)).timestamp) })),
  ),
  r(bad(M.sequence), "order: old timestamp, another cmi5 session", (a) =>
    post(a, init(a, { timestamp: LONG_AGO, context: context(a, CMI5, randomUUID()) })),
  ),
  r(
    bad(M.sequence),
    "order: Tin Can attachments, old timestamp",
    (a) => post(a, plain(a, "experienced", { attachments: [], timestamp: LONG_AGO })),
    XAPI,
  ),
];
/** cmi5 launch data, then initialized first, then the defined verb itself. */
const CMI5_ROWS: Row[] = [
  r(bad(M.context), "cmi5 without statement ID", (a) => post(a, without(init(a), "id"))),
  r(bad(M.context), "cmi5 with its ID only in statementId", (a) => post(a, without(init(a), "id"), withId())),
  r(bad(M.context), "cmi5 without timestamp", (a) => post(a, without(init(a), "timestamp"))),
  r(bad(M.context), "cmi5 with another session ID", (a) =>
    post(a, init(a, { context: context(a, CMI5, randomUUID()) })),
  ),
  r(bad(M.context), "cmi5 without the AU in grouping", (a) =>
    post(a, init(a, { context: { ...context(a), contextActivities: { category: CMI5 } } })),
  ),
  r(bad(M.context), "order: another session ID before initialized", (a) =>
    post(a, cmi(a, "completed", { context: context(a, CMI5, randomUUID()) })),
  ),
  r(bad(M.first), "passed before initialized", (a) => post(a, cmi(a, "passed"))),
  r(bad(M.first), "a statement outside the profile before initialized", (a) => post(a, plain(a, "experienced"))),
  r(bad(M.first), "order: initialized of another activity first", (a) => post(a, init(a, { object: { id: OTHER } }))),
  r(bad(M.verb), "a defined verb on another activity", (a) =>
    after(begun(a), () => post(a, cmi(a, "completed", { object: { id: OTHER } }))),
  ),
  r(bad(M.verb), "a verb cmi5 does not define", (a) => after(begun(a), () => post(a, cmi(a, "experienced")))),
  r(bad(M.verb), "initialized twice", (a) => after(begun(a), () => post(a, init(a)))),
  r(
    bad(M.verb),
    "order: completed twice in one session",
    (a) => after(done(a, "completed"), () => post(a, cmi(a, "completed"))),
    OWN,
  ),
  r(bad(M.verb), "order: completed of another activity without duration", (a) =>
    after(begun(a), () => post(a, cmi(a, "completed", { object: { id: OTHER }, result: undefined }))),
  ),
];
/** One result after initialized: [name, verb, result, the refusal's text]. */
const RESULTS = [
  ["completed without duration", "completed", { completion: true }, M.duration],
  ["terminated without duration", "terminated", {}, M.duration],
  ["order: completed, no duration, completion false", "completed", { completion: false }, M.duration],
  ["completed with completion false", "completed", { completion: false, duration: "PT1S" }, M.contradicts],
  ["passed with success false", "passed", { success: false, duration: "PT1S" }, M.contradicts],
  ["passed without success", "passed", { score: { scaled: 0.8 }, duration: "PT1S" }, M.contradicts],
  ["failed with success true", "failed", { success: true, duration: "PT1S" }, M.contradicts],
  ["order: passed, success false, a completion", "passed", { success: false, completion: true }, M.duration],
  [
    "order: passed, success false, completion, duration",
    "passed",
    { ...LOW, success: false, completion: true },
    M.contradicts,
  ],
  ["passed with a completion", "passed", { success: true, completion: true, duration: "PT1S" }, M.property],
  ["completed with a success", "completed", { completion: true, success: true, duration: "PT1S" }, M.property],
  ["terminated with a success", "terminated", { success: true, duration: "PT1S" }, M.property],
  ["passed below the mastery score", "passed", LOW, M.mastery],
  ["failed at the mastery score", "failed", { success: false, score: { scaled: 0.7 }, duration: "PT1S" }, M.mastery],
] as const;
/** Duration, contradiction, permitted properties, outcome, mastery score and attachments, in this order. */
const RESULT_ROWS: Row[] = [
  ...RESULTS.map(([name, verb, result, message]) =>
    r(bad(message), name, (a) => after(begun(a), () => post(a, cmi(a, verb, { result })))),
  ),
  r(bad(M.property), "initialized with a completion", (a) => post(a, init(a, { result: { completion: true } }))),
  r(
    bad(M.outcome),
    "completed again in a later session",
    (a) => later(a, "completed", (b) => post(b, cmi(b, "completed"))),
    OWN,
  ),
  r(
    bad(M.outcome),
    "failed in a later session after passed",
    (a) => later(a, "passed", (b) => post(b, cmi(b, "failed"))),
    OWN,
  ),
  r(bad(M.outcome), "passed after failed in one session", (a) =>
    after(done(a, "failed"), () => post(a, cmi(a, "passed"))),
  ),
  r(
    bad(M.property),
    "order: a success on completed in a later session",
    (a) =>
      later(a, "completed", (b) =>
        post(b, cmi(b, "completed", { result: { completion: true, success: true, duration: "PT1S" } })),
      ),
    OWN,
  ),
  r(bad(M.outcome), "order: passed below mastery after failed", (a) =>
    after(done(a, "failed"), () => post(a, cmi(a, "passed", { result: LOW }))),
  ),
  r(bad(M.mastery), "order: passed below mastery with attachments", (a) =>
    after(begun(a), () => post(a, cmi(a, "passed", { result: LOW, attachments: [] }))),
  ),
  r(bad(M.attachments), "Tin Can attachments", (a) => post(a, plain(a, "experienced", { attachments: [] })), XAPI),
  r(bad(M.attachments), "cmi5 attachments outside the profile", (a) =>
    after(begun(a), () => post(a, plain(a, "experienced", { attachments: [] }))),
  ),
];

for (const row of [...REQUEST_ROWS, ...SCOPE_ROWS, ...SESSION_ROWS, ...CMI5_ROWS, ...RESULT_ROWS])
  it(`${row.want.status} ${row.want.error}: ${row.name}`, async () => {
    const a = await launch(home, await lesson(row.kind ?? "cmi5", !!row.own));
    expect(refusal(await row.run(a))).toEqual(shape(row.want));
  });

// Each organisation is an LRS of its own (xAPI 1.0.3: a statement ID is unique per LRS, migration 0560): an ID that
// another organisation holds is stored like an unknown one, so the answer never tells that it exists elsewhere.
it("stores a statement ID another organisation's learner holds like an unknown one", async () => {
  const away = await org();
  const theirs = await launch(away, await item(away, "xapi"));
  const id = randomUUID();
  await ok(theirs, plain(theirs, "experienced", { id }));
  const mine = await launch(home, await lesson("xapi", false));
  const res = await post(mine, plain(mine, "experienced", { id }));
  expect(res.statusCode, res.body).toBe(200);
  expect(res.json()).toEqual([id]);
  const read = async (a: Launch) =>
    (
      await ctx.app.inject({ method: "GET", url: a.endpoint + "statements?statementId=" + id, headers: a.headers })
    ).json();
  expect((await read(mine)).context.registration).toBe(mine.registrationId);
  expect((await read(theirs)).context.registration).toBe(theirs.registrationId);
});

it("accepts a stored statement again under its ID by the same learner, also after terminated", async () => {
  const a = await launch(home, await lesson("cmi5", false));
  const start = init(a),
    end = cmi(a, "terminated");
  const first = await post(a, start);
  expect(first.statusCode, first.body).toBe(200);
  expect(first.json()).toEqual([start.id]);
  await ok(a, end);
  const again = await post(a, [start, end]);
  expect(again.statusCode, again.body).toBe(200);
  expect(again.json()).toEqual([start.id, end.id]);
  const replayed = await put(a, end, "?statementId=" + end.id);
  expect(replayed.statusCode, replayed.body).toBe(204);
  expect(replayed.body).toBe("");
});

it("refuses a colleague in the same organisation who sends a learner's stored statement again", async () => {
  const a = await launch(home, await lesson("cmi5", false));
  const kept = await stored(a);
  const colleague = await launch({ ...home, learner: await addUser(ctx.app, home.owner, "student") }, a.item);
  await begun(colleague);
  expect(refusal(await post(colleague, kept))).toEqual(shape(FORBIDDEN));
  expect(refusal(await put(colleague, kept, "?statementId=" + kept.id))).toEqual(shape(FORBIDDEN));
});

// A statement without timestamp gets one from the LRS (xAPI 1.0.3): now, but never before the session's last one.
it("accepts a statement without timestamp after one a little ahead of the server's clock", async () => {
  const a = await launch(home, await lesson("xapi", false));
  const soon = new Date(Date.now() + 30_000).toISOString();
  await ok(a, plain(a, "experienced", { timestamp: soon }));
  const res = await post(a, without(plain(a, "experienced"), "timestamp"));
  expect(res.statusCode, res.body).toBe(200);
  const [s] = await ctx.services.sql<{ last: Date }[]>`select last_timestamp as last from package_sessions
    where id=${a.sessionId}`;
  expect(s!.last.getTime()).toBeGreaterThanOrEqual(Date.parse(soon));
  await ok(a, plain(a, "experienced", { timestamp: new Date(Date.parse(soon) + 1000).toISOString() }));
});

it("keeps a whole batch out when one statement in it is refused", async () => {
  const a = await launch(home, await lesson("cmi5", false));
  const start = init(a),
    low = cmi(a, "passed", { result: LOW });
  expect(refusal(await post(a, [start, low]))).toEqual(shape(bad(M.mastery)));
  const kept = await ctx.services.sql<{ verb: string }[]>`select statement->'verb'->>'id' as verb
    from package_statements where session_id=${a.sessionId}`;
  expect(kept.map((s) => s.verb)).toEqual([VERB + "launched"]);
  await begun(a);
});

it("takes a Tin Can statement without ID, timestamp or cmi5 context", async () => {
  const a = await launch(home, await lesson("xapi", false));
  const res = await post(a, {
    actor: a.actor,
    verb: { id: VERB + "experienced" },
    object: { id: a.activityId },
    context: { registration: a.registrationId },
  });
  expect(res.statusCode, res.body).toBe(200);
  expect(res.json()).toEqual([expect.stringMatching(/^[0-9a-f-]{36}$/)]);
});

/** The course and module a lesson sits in. */
async function placeOf(id: string) {
  const [row] = await ctx.services.sql<{ courseId: string; moduleId: string }[]>`select m.course_id, m.id as module_id
    from learning_objects lo join course_modules m on m.id=lo.module_id where lo.id=${id}`;
  return row!;
}

it("409 standard_changed: a statement after the course was published again with a change", async () => {
  const a = await launch(home, await lesson("cmi5", true));
  const { courseId, moduleId } = await placeOf(a.item);
  const added = await ctx.app.inject({
    method: "POST",
    url: `/v1/modules/${moduleId}/learning-objects`,
    headers: bearer(home.owner.token),
    payload: { type: "video", title: "Added", durationSeconds: 60, skillTags: ["k8s.services"] },
  });
  expect(added.statusCode, added.body).toBe(201);
  const republished = await ctx.app.inject({
    method: "POST",
    url: `/v1/courses/${courseId}/publish`,
    headers: bearer(home.owner.token),
    payload: {},
  });
  expect(republished.statusCode, republished.body).toBe(200);
  expect(refusal(await post(a, init(a)))).toEqual(shape(CHANGED));
});

it("409 standard_changed: a statement after a new training round of the course opened", async () => {
  const a = await launch(home, await lesson("cmi5", true));
  const { courseId } = await placeOf(a.item);
  await openProgramRound(ctx, home.owner.user.tenantId, home.learner.user.id, home.owner.user.id, courseId);
  expect(refusal(await post(a, init(a)))).toEqual(shape(CHANGED));
});
