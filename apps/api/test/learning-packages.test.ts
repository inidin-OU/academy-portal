import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, expect, it } from "vitest";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { cmi5Fixture, h5pFixture, xapiFixture, openProgramRound } from "./learning-package-fixtures.js";
import { readPackage } from "../src/modules/learning-standards/packages.js";
import { unzip, zip } from "../src/interop/zip.js";
import { CMI5_CATEGORY, SESSION_EXT } from "../src/interop/cmi5.js";
let ctx: TestContext, owner: Awaited<ReturnType<typeof signup>>, learner: Awaited<ReturnType<typeof addUser>>;
beforeAll(async () => {
  ctx = await createTestApp({ scorm: { contentUrl: "http://content.test" } });
  owner = await signup(ctx.app);
  learner = await addUser(ctx.app, owner, "student");
});
afterAll(async () => {
  await ctx.close();
});
const call = (method: "GET" | "POST" | "PUT" | "PATCH", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
async function item(archive = cmi5Fixture()) {
  const { course, module } = await draftCourse(ctx.app, owner.token, "Package course");
  const id = (
    await call("POST", `/v1/modules/${module.id}/learning-objects`, owner.token, { type: "external", title: "Package" })
  ).json().learningObject.id as string;
  const imported = await ctx.app.inject({
    method: "POST",
    url: `/v1/learning-objects/${id}/external/package`,
    headers: { ...bearer(owner.token), "content-type": "application/zip" },
    payload: archive,
  });
  expect(imported.statusCode, imported.body).toBe(201);
  await call("POST", `/v1/courses/${course.id}/publish`, owner.token, {});
  return { id, courseId: course.id, package: imported.json().package };
}
async function launch(id: string) {
  const response = await call("POST", `/v1/learning-objects/${id}/external/package/launch`, learner.token, {});
  expect(response.statusCode, response.body).toBe(200);
  // Through the content host's session page (ADR 0337): its one-time ticket becomes that host's media cookie.
  const data = response.json(),
    entry = new URL(data.url);
  expect(entry.pathname).toBe("/scorm/media-session");
  const opened = await ctx.app.inject({ url: entry.pathname + entry.search, headers: { host: "content.test" } });
  expect(opened.statusCode, opened.body).toBe(303);
  const cookie = String(opened.headers["set-cookie"]).split(";")[0]!;
  const url = new URL(entry.searchParams.get("next")! + entry.hash, "http://content.test"),
    q = url.hash ? new URLSearchParams(url.hash.slice(1)) : url.searchParams;
  const fetchUrl = q.get("fetch");
  const token = fetchUrl
    ? (await ctx.app.inject({ method: "POST", url: fetchUrl })).json()["auth-token"]
    : q.get("auth")!.slice(6);
  const headers = { authorization: "Basic " + token, "x-experience-api-version": "1.0.3", origin: "null" };
  const actor = JSON.parse(q.get("actor")!),
    activityId = q.get("activityId")!,
    registration = q.get("registration")!,
    endpoint = q.get("endpoint")!;
  const stateUrl =
    endpoint +
    "activities/state?" +
    new URLSearchParams({ activityId, registration, agent: JSON.stringify(actor), stateId: "LMS.LaunchData" });
  const ld = await ctx.app.inject({ url: stateUrl, headers });
  expect(ld.statusCode, ld.body).toBe(200);
  return {
    ...data,
    actor,
    activityId,
    registration,
    endpoint,
    headers,
    stateUrl,
    launchData: ld.json(),
    fetchUrl,
    url,
    cookie,
  };
}
function statement(a: Awaited<ReturnType<typeof launch>>, name: string, extras: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    actor: a.actor,
    verb: { id: "http://adlnet.gov/expapi/verbs/" + name },
    object: { id: a.activityId, objectType: "Activity" },
    timestamp: new Date(Date.now() + 1000).toISOString(),
    context: {
      ...a.launchData.contextTemplate,
      contextActivities: { ...a.launchData.contextTemplate.contextActivities, category: [{ id: CMI5_CATEGORY }] },
    },
    ...(name === "completed"
      ? { result: { completion: true, duration: "PT1S" } }
      : name === "passed"
        ? { result: { success: true, score: { scaled: 0.8 }, duration: "PT1S" } }
        : name === "terminated"
          ? { result: { duration: "PT1S" } }
          : {}),
    ...extras,
  };
}
const send = (a: Awaited<ReturnType<typeof launch>>, payload: unknown) =>
  ctx.app.inject({ method: "POST", url: a.endpoint + "statements", headers: a.headers, payload: payload as object });
it("reads cmi5, Tin Can and H5P and rejects traversal, entities, ambiguity and missing libraries", () => {
  const read = (b: Buffer) =>
    readPackage(unzip(b, { maxEntries: 100, maxBytes: 100000, maxEntryBytes: 50000 }), randomUUID());
  expect(read(cmi5Fixture()).units[0]?.moveOn).toBe("CompletedAndPassed");
  expect(read(xapiFixture()).kind).toBe("xapi");
  expect(read(h5pFixture()).kind).toBe("h5p");
  expect(() => read(zip([{ name: "cmi5.xml", data: '<!DOCTYPE x [<!ENTITY e "x">]><courseStructure/>' }]))).toThrow();
  expect(() =>
    read(
      zip([
        { name: "cmi5.xml", data: "x" },
        { name: "tincan.xml", data: "x" },
      ]),
    ),
  ).toThrow(/exactly one/);
  expect(() => read(zip([{ name: "../outside", data: "x" }]))).toThrow();
  const h = unzip(h5pFixture(), { maxEntries: 100, maxBytes: 100000, maxEntryBytes: 50000 });
  expect(() =>
    readPackage(
      h.filter((f) => !f.name.endsWith("fixture.js")),
      randomUUID(),
    ),
  ).toThrow(/missing H5P/);
});
it("handles one-time auth, isolated content, launch data and cmi5 moveOn across a resumed session", async () => {
  const i = await item(),
    a = await launch(i.id);
  expect(a.activityId).not.toBe("https://publisher.example/au");
  expect(a.launchData.contextTemplate.extensions[SESSION_EXT]).toBe(a.sessionId);
  expect((await ctx.app.inject({ method: "POST", url: a.fetchUrl })).json()["error-code"]).toBe("1");
  // Without the cookie and without this launch's key: no way in (ADR 0337).
  expect(
    (await ctx.app.inject({ url: a.url.pathname.replace(/~[\w-]{43}\//, "/"), headers: { host: "content.test" } }))
      .statusCode,
  ).toBe(401);
  // With the key: until the sign-in that launched it ends.
  expect((await ctx.app.inject({ url: a.url.pathname, headers: { host: "content.test" } })).statusCode).toBe(200);
  const page = await ctx.app.inject({ url: a.url.pathname, headers: { host: "content.test", cookie: a.cookie } });
  expect(page.statusCode, page.body).toBe(200);
  expect(page.headers["content-security-policy"]).toContain("sandbox allow-scripts");
  expect(page.headers["content-security-policy"]).not.toContain("allow-same-origin");
  expect(page.headers["x-frame-options"]).toBeUndefined();
  expect((await ctx.app.inject({ url: a.url.pathname, headers: { cookie: a.cookie } })).statusCode).toBe(404);
  expect((await send(a, statement(a, "passed"))).statusCode).toBe(400);
  expect((await send(a, statement(a, "initialized"))).statusCode).toBe(200);
  const completed = statement(a, "completed");
  expect((await send(a, completed)).statusCode).toBe(200);
  expect((await send(a, completed)).statusCode).toBe(200);
  expect(
    (
      await ctx.services
        .sql`select learning_object_id from lo_progress where user_id=${learner.user.id} and learning_object_id=${i.id} and status='completed'`
    ).length,
  ).toBe(0);
  const resumed = await launch(i.id);
  expect(resumed.registration).toBe(a.registration);
  expect(resumed.sessionId).not.toBe(a.sessionId);
  expect((await send(a, statement(a, "passed"))).statusCode).toBe(403);
  expect((await send(resumed, statement(resumed, "initialized"))).statusCode).toBe(200);
  const passed = await send(resumed, statement(resumed, "passed"));
  expect(passed.statusCode, passed.body).toBe(200);
  expect(
    (
      await ctx.services
        .sql`select status from lo_progress where user_id=${learner.user.id} and learning_object_id=${i.id}`
    )[0]?.status,
  ).toBe("completed");
  const records = await ctx.app.inject({ url: resumed.endpoint + "statements", headers: resumed.headers });
  expect(records.statusCode, records.body).toBe(200);
  expect(
    records
      .json()
      .statements.filter((s: { verb: { id: string } }) => s.verb.id === "https://w3id.org/xapi/adl/verbs/satisfied"),
  ).toHaveLength(2);
});
it("persists bounded state with ETags, guards launch data, and supports sandbox CORS preflight", async () => {
  const i = await item(),
    a = await launch(i.id),
    url = a.stateUrl.replace("LMS.LaunchData", "bookmark");
  const preflight = await ctx.app.inject({
    method: "OPTIONS",
    url,
    headers: {
      origin: "null",
      "access-control-request-method": "PUT",
      "access-control-request-headers": "authorization,content-type,x-experience-api-version,if-match",
    },
  });
  expect(preflight.statusCode, preflight.body).toBe(204);
  expect(preflight.headers["access-control-allow-origin"]).toBe("*");
  expect(preflight.headers["access-control-allow-methods"]).toContain("PUT");
  const written = await ctx.app.inject({
    method: "PUT",
    url,
    headers: { ...a.headers, "content-type": "application/json" },
    payload: { page: 3 },
  });
  expect(written.statusCode, written.body).toBe(204);
  const etag = written.headers.etag;
  const read = await ctx.app.inject({ url, headers: a.headers });
  expect(read.json()).toEqual({ page: 3 });
  expect(read.headers.etag).toBe(etag);
  expect(
    (await ctx.app.inject({ method: "PUT", url, headers: { ...a.headers, "if-match": '"bad"' }, payload: { page: 4 } }))
      .statusCode,
  ).toBe(412);
  expect(
    (await ctx.app.inject({ method: "PUT", url: a.stateUrl, headers: a.headers, payload: { moveOn: "NotApplicable" } }))
      .statusCode,
  ).toBe(403);
  const other = await launch(i.id);
  expect(
    (
      await ctx.app.inject({ url: other.stateUrl.replace("LMS.LaunchData", "bookmark"), headers: other.headers })
    ).json(),
  ).toEqual({ page: 3 });
});
it("rejects wrong actor, registration, cmi5 session, conflicting IDs, failures and post-termination writes", async () => {
  const i = await item(),
    a = await launch(i.id);
  expect(
    (
      await send(
        a,
        statement(a, "initialized", {
          actor: { objectType: "Agent", account: { homePage: "https://evil.example", name: "other" } },
        }),
      )
    ).statusCode,
  ).toBe(403);
  expect((await send(a, statement(a, "initialized", { context: { registration: randomUUID() } }))).statusCode).toBe(
    403,
  );
  const init = statement(a, "initialized");
  expect((await send(a, init)).statusCode).toBe(200);
  expect((await send(a, { ...init, verb: { id: "https://evil.example/changed" } })).statusCode).toBe(409);
  expect(
    (await send(a, statement(a, "passed", { result: { success: true, score: { scaled: 0.1 }, duration: "PT1S" } })))
      .statusCode,
  ).toBe(400);
  expect((await send(a, statement(a, "terminated"))).statusCode).toBe(200);
  expect((await send(a, statement(a, "completed"))).statusCode).toBe(403);
});
it("imports and completes Tin Can and H5P without accepting child results as the whole lesson", async () => {
  for (const archive of [xapiFixture(), h5pFixture()]) {
    const i = await item(archive),
      a = await launch(i.id);
    if (a.kind === "h5p") {
      const page = await ctx.app.inject({ url: a.url.pathname, headers: { host: "content.test", cookie: a.cookie } });
      expect(page.body).toContain("H5PStandalone.H5P");
      expect(
        (
          await ctx.app.inject({
            url: "/scorm/standards-runtime/main.bundle.js",
            headers: { host: "content.test", cookie: a.cookie },
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (await ctx.app.inject({ url: "/scorm/standards-runtime/main.bundle.js", headers: { host: "content.test" } }))
          .statusCode,
      ).toBe(401);
      // The package's own fetch() sends no cookie from its opaque frame: the launch's key in the path stands for the sign-in (ADR 0337).
      expect(a.url.pathname).toMatch(/^\/scorm\/standards\/[\w-]+\.[\w-]+~[\w-]{43}\/__h5p$/);
      const base = a.url.pathname.replace(/__h5p$/, "");
      expect((await ctx.app.inject({ url: a.url.pathname, headers: { host: "content.test" } })).statusCode).toBe(200);
      expect(
        (await ctx.app.inject({ url: base + "__runtime/main.bundle.js", headers: { host: "content.test" } }))
          .statusCode,
      ).toBe(200);
      expect((await ctx.app.inject({ url: base + "h5p.json", headers: { host: "content.test" } })).statusCode).toBe(
        200,
      );
      // Another key, or none: no way in without the cookie.
      const forged = base.replace(/~[\w-]{43}\/$/, "~" + "x".repeat(43) + "/");
      expect((await ctx.app.inject({ url: forged + "h5p.json", headers: { host: "content.test" } })).statusCode).toBe(
        401,
      );
      expect(
        (
          await ctx.app.inject({
            url: base.replace(/~[\w-]{43}\/$/, "/") + "h5p.json",
            headers: { host: "content.test" },
          })
        ).statusCode,
      ).toBe(401);
    }
    const child = statement(a, "completed", {
      object: { id: "https://publisher.example/child" },
      context: { registration: a.registration },
    });
    expect((await send(a, child)).statusCode).toBe(200);
    expect(
      (
        await ctx.services
          .sql`select learning_object_id from lo_progress where user_id=${learner.user.id} and learning_object_id=${i.id}`
      ).length,
    ).toBe(0);
    const main = await send(a, statement(a, "completed", { context: { registration: a.registration } }));
    expect(main.statusCode, main.body).toBe(200);
    expect(
      (
        await ctx.services
          .sql`select status from lo_progress where user_id=${learner.user.id} and learning_object_id=${i.id}`
      )[0]?.status,
    ).toBe("completed");
  }
});
it("starts a new registration for a repeated programme and blocks the previous attempt", async () => {
  const i = await item(),
    a = await launch(i.id);
  expect((await send(a, statement(a, "initialized"))).statusCode).toBe(200);
  expect((await send(a, statement(a, "completed"))).statusCode).toBe(200);
  await openProgramRound(ctx, owner.user.tenantId, learner.user.id, owner.user.id, i.courseId);
  expect((await send(a, statement(a, "passed"))).statusCode).toBe(409);
  const fresh = await launch(i.id);
  expect(fresh.registration).not.toBe(a.registration);
  expect((await send(fresh, statement(fresh, "initialized"))).statusCode).toBe(200);
  expect((await send(fresh, statement(fresh, "passed"))).statusCode).toBe(200);
  expect(
    (
      await ctx.services
        .sql`select status from lo_progress where user_id=${learner.user.id} and learning_object_id=${i.id}`
    ).length,
  ).toBe(0);
  expect((await send(fresh, statement(fresh, "completed"))).statusCode).toBe(200);
  expect(
    (
      await ctx.services
        .sql`select status from lo_progress where user_id=${learner.user.id} and learning_object_id=${i.id}`
    )[0]?.status,
  ).toBe("completed");
});
it("carries a package's scaled result into the training round, and makes none up from completion alone (ADR 0078)", async () => {
  const i = await item();
  const team = (await call("POST", "/v1/teams", owner.token, { name: "Package learners" })).json().team;
  await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: [learner.user.id] });
  await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, { courseId: i.courseId, kind: "mandatory" });
  for (const other of await ctx.services.sql<
    { id: string }[]
  >`select lo.id from learning_objects lo join course_modules m on m.id=lo.module_id where m.course_id=${i.courseId} and lo.id<>${i.id}`)
    await call("PUT", `/v1/learning-objects/${other.id}/progress`, learner.token, { completed: true });
  const a = await launch(i.id);
  expect((await send(a, statement(a, "initialized"))).statusCode).toBe(200);
  expect((await send(a, statement(a, "passed"))).statusCode).toBe(200);
  expect((await send(a, statement(a, "completed"))).statusCode).toBe(200);
  const [round] = await ctx.services.sql<
    { status: string; score: string | null }[]
  >`select r.status,r.score from training_records r
   join training_requirements q on q.id=r.requirement_id where r.user_id=${learner.user.id} and q.course_id=${i.courseId}`;
  expect(round!.status).toBe("completed");
  expect(Number(round!.score)).toBeCloseTo(0.8, 4);
});
it("preserves historical packages and rejects stale versions, outsiders and suspended learners", async () => {
  const i = await item(),
    a = await launch(i.id);
  const other = await signup(ctx.app);
  expect((await call("POST", `/v1/learning-objects/${i.id}/external/package/launch`, other.token, {})).statusCode).toBe(
    404,
  );
  const imported = await ctx.app.inject({
    method: "POST",
    url: `/v1/learning-objects/${i.id}/external/package`,
    headers: { ...bearer(owner.token), "content-type": "application/zip" },
    payload: xapiFixture(),
  });
  expect(imported.statusCode).toBe(201);
  expect((await send(a, statement(a, "initialized"))).statusCode).toBe(409);
  expect((await ctx.services.sql`select id from learning_packages where learning_object_id=${i.id}`).length).toBe(2);
  const next = await launch(i.id);
  await ctx.services.sql`update users set suspended_at=now() where id=${learner.user.id}`;
  expect(
    (await send(next, statement(next, "completed", { context: { registration: next.registration } }))).statusCode,
  ).toBe(403);
  await ctx.services.sql`update users set suspended_at=null where id=${learner.user.id}`;
});
it("keeps the package, registrations and statements of past rounds when the lesson is removed (ADR 0075)", async () => {
  const i = await item(),
    a = await launch(i.id);
  expect((await send(a, statement(a, "initialized"))).statusCode).toBe(200);
  expect((await send(a, statement(a, "completed"))).statusCode).toBe(200);
  const count = async () =>
    (
      await ctx.services.sql<
        { n: number }[]
      >`select count(*)::int as n from package_statements s join package_sessions ps on ps.id=s.session_id
   join package_registrations r on r.id=ps.registration_id join learning_packages p on p.id=r.package_id where p.learning_object_id=${i.id}`
    )[0]!.n;
  const before = await count();
  expect(before).toBeGreaterThan(0);
  const removed = await ctx.app.inject({
    method: "DELETE",
    url: `/v1/learning-objects/${i.id}`,
    headers: bearer(owner.token),
  });
  expect(removed.statusCode, removed.body).toBeLessThan(300);
  // To the trash first (ADR 0326), then deleted for good.
  expect(
    await ctx.services.sql`select 1 from learning_objects where id=${i.id} and trashed_at is not null`,
  ).toHaveLength(1);
  const [entry] = await ctx.services.sql<{ id: string }[]>`select id from trash_items where item_id=${i.id}`;
  expect(
    (await ctx.app.inject({ method: "DELETE", url: `/v1/trash/${entry!.id}`, headers: bearer(owner.token) }))
      .statusCode,
  ).toBe(200);
  expect(await ctx.services.sql`select 1 from learning_objects where id=${i.id}`).toHaveLength(0);
  expect(await count()).toBe(before);
  const [r] = await ctx.services.sql<
    { courseVersionId: string }[]
  >`select r.course_version_id from package_registrations r join learning_packages p on p.id=r.package_id where p.learning_object_id=${i.id}`;
  const [v] = await ctx.services.sql<
    { snapshot: unknown }[]
  >`select snapshot from course_versions where id=${r!.courseVersionId}`;
  expect(JSON.stringify(v!.snapshot)).toContain(i.id);
  // Nothing more is written for a lesson that is gone.
  expect((await send(a, statement(a, "terminated"))).statusCode).not.toBe(200);
});
