/** Verifies SCORM package import, its stored content and the learner launch and reporting routes. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ScormLaunch } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { readManifest } from "../src/interop/scorm.js";
import { unzip, zip } from "../src/interop/zip.js";
import { LAB_PREVIEW_PAGE, scormSeconds } from "../src/modules/scorm/routes.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
const CONTENT = "http://content.test";
beforeAll(async () => {
  ctx = await createTestApp({ scorm: { contentUrl: CONTENT } } as Partial<ReturnType<typeof loadConfig>>);
});
afterAll(async () => {
  await ctx.close();
});

const call = (method: "GET" | "POST" | "PUT" | "PATCH", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

const LIMITS = { maxEntries: 100, maxBytes: 1_000_000, maxEntryBytes: 500_000 };
const manifest = (body = "") => `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="m1" version="1.0" xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="org1">
    <organization identifier="org1"><title>Fire &amp; safety</title>
      <item identifier="i1" identifierref="r1"><title>Part one</title><adlcp:masteryscore>70</adlcp:masteryscore></item>
      ${body}
    </organization>
  </organizations>
  <resources>
    <resource identifier="r1" type="webcontent" adlcp:scormtype="sco" href="index.html" xml:base="sco/"><file href="sco/index.html"/></resource>
  </resources>
</manifest>`;

describe("SCORM packages", () => {
  it("reads only safe archives and SCORM 1.2 manifests", () => {
    expect(() => unzip(zip([{ name: "../evil.html", data: "x" }]), LIMITS)).toThrow(/unsafe path/);
    expect(() => unzip(zip([{ name: "/etc/passwd", data: "x" }]), LIMITS)).toThrow(/unsafe path/);
    expect(() =>
      unzip(
        zip([
          { name: "a.html", data: "x" },
          { name: "A.html", data: "y" },
        ]),
        LIMITS,
      ),
    ).toThrow(/duplicate/);
    expect(() => unzip(zip([{ name: "big.bin", data: Buffer.alloc(600_000) }]), LIMITS)).toThrow(/too large/);
    expect(() => unzip(Buffer.from("not a zip at all, really not"), LIMITS)).toThrow(/not a ZIP/);
    expect(unzip(zip([{ name: "./sco/index.html", data: "<p>hi</p>" }]), LIMITS)).toEqual([
      { name: "sco/index.html", data: Buffer.from("<p>hi</p>") },
    ]);

    expect(readManifest(manifest())).toEqual({
      title: "Fire & safety",
      scos: [{ identifier: "i1", title: "Part one", href: "sco/index.html", masteryScore: 70 }],
    });
    expect(() => readManifest(`<!DOCTYPE x [<!ENTITY e "boom">]>${manifest()}`)).toThrow(/document type or entities/);
    expect(() =>
      readManifest(
        manifest().replace("<schemaversion>1.2</schemaversion>", "<schemaversion>2004 4th Edition</schemaversion>"),
      ),
    ).toThrow(/SCORM 2004/);
    expect(() => readManifest(manifest().replace('href="index.html" xml:base="sco/"', 'href="../../x.html"'))).toThrow(
      /leaves the package/,
    );
    expect(scormSeconds("0001:02:03.50")).toBe(3723);
    expect(scormSeconds("nonsense")).toBeNull();
  });

  it("imports, launches only on the content host, saves what the package reports and completes the item", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const { course, module } = await draftCourse(ctx.app, owner.token, "Fire safety");
    const item = (
      await call("POST", `/v1/modules/${module.id}/learning-objects`, owner.token, {
        type: "scorm",
        title: "Fire drill",
        durationSeconds: 600,
        skillTags: [],
      })
    ).json().learningObject;
    const pkg = zip([
      { name: "imsmanifest.xml", data: manifest() },
      { name: "sco/index.html", data: "<!doctype html><title>SCO</title><script>/* package */</script>" },
      { name: "sco/style.css", data: "body{}" },
    ]);
    const bad = await ctx.app.inject({
      method: "POST",
      url: `/v1/learning-objects/${item.id}/scorm`,
      headers: { ...bearer(owner.token), "content-type": "application/zip" },
      payload: zip([{ name: "index.html", data: "x" }]),
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toBe("scorm_invalid");
    const imported = await ctx.app.inject({
      method: "POST",
      url: `/v1/learning-objects/${item.id}/scorm`,
      headers: { ...bearer(owner.token), "content-type": "application/zip" },
      payload: pkg,
    });
    expect(imported.statusCode).toBe(201);
    expect(imported.json().package).toMatchObject({
      title: "Fire & safety",
      fileCount: 3,
      scos: [{ identifier: "i1", title: "Part one" }],
    });
    // The package id is managed by the import alone.
    expect(
      (
        await call("PATCH", `/v1/learning-objects/${item.id}`, owner.token, {
          content: { packageId: "00000000-0000-4000-8000-000000000000" },
        })
      ).statusCode,
    ).toBe(400);
    await call("POST", `/v1/courses/${course.id}/publish`, owner.token);

    const launch: ScormLaunch = (
      await call("POST", `/v1/learning-objects/${item.id}/scorm/launch`, learner.token, {})
    ).json();
    expect(launch).toMatchObject({
      contentOrigin: CONTENT,
      sco: "i1",
      cmi: {
        "cmi.core.entry": "ab-initio",
        "cmi.core.lesson_status": "not attempted",
        "cmi.student_data.mastery_score": "70",
      },
    });
    // The frame opens the content host's session page first: a one-time ticket from this signed-in
    // launch becomes that host's media cookie, then the launch page follows (ADR 0337).
    const entry = new URL(launch.launchUrl);
    expect(entry.pathname).toBe("/scorm/media-session");
    const url = new URL(entry.searchParams.get("next")!, CONTENT);
    expect(
      (await ctx.app.inject({ method: "GET", url: `${url.pathname}${url.search}`, headers: { host: "content.test" } }))
        .statusCode,
    ).toBe(401);
    const opened = await ctx.app.inject({
      method: "GET",
      url: `${entry.pathname}${entry.search}`,
      headers: { host: "content.test" },
    });
    expect(opened.statusCode).toBe(303);
    expect(opened.headers.location).toBe(`${url.pathname}${url.search}`);
    const set = String(opened.headers["set-cookie"]);
    expect(set).toMatch(
      /^academy_media=[A-Za-z0-9_-]{43}; Path=\/scorm\/; Max-Age=\d+; HttpOnly; Secure; SameSite=None; Partitioned$/,
    );
    const cookie = set.split(";")[0]!;
    // The ticket works once; another host or a path off the package paths gets nothing.
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: `${entry.pathname}${entry.search}`,
          headers: { host: "content.test" },
        })
      ).statusCode,
    ).toBe(401);
    expect((await ctx.app.inject({ method: "GET", url: `${entry.pathname}${entry.search}` })).statusCode).toBe(404);
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: `/scorm/media-session?ticket=x&next=${encodeURIComponent("https://elsewhere.test/")}`,
          headers: { host: "content.test" },
        })
      ).statusCode,
    ).toBe(400);
    // Files and the launch page come from the content host only, signed in.
    const page = await ctx.app.inject({
      method: "GET",
      url: `${url.pathname}${url.search}`,
      headers: { host: "content.test", cookie },
    });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('"href":"sco/index.html"');
    expect(page.body).toContain(`"appOrigin":"${new URL(loadConfig().webUrl).origin}"`);
    expect(page.headers["content-security-policy"]).toContain("frame-ancestors");
    const file = url.pathname.replace("__launch", "sco/index.html");
    expect(
      (await ctx.app.inject({ method: "GET", url: file, headers: { host: "content.test", cookie } })).statusCode,
    ).toBe(200);
    expect((await ctx.app.inject({ method: "GET", url: file, headers: { host: "content.test" } })).statusCode).toBe(
      401,
    );
    expect((await ctx.app.inject({ method: "GET", url: file, headers: { cookie } })).statusCode).toBe(404);
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: url.pathname.replace("__launch", "..%2F..%2Fimsmanifest.xml"),
          headers: { host: "content.test", cookie },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: file.replace(/scorm\/[^/]+/, "scorm/forged.token"),
          headers: { host: "content.test", cookie },
        })
      ).statusCode,
    ).toBe(403);

    // The learner can't just mark it done; a commit needs this attempt's capability.
    expect(
      (await call("PUT", `/v1/learning-objects/${item.id}/progress`, learner.token, { completed: true })).json().error,
    ).toBe("scorm_completion");
    expect(
      (
        await call("PUT", `/v1/scorm/attempts/${launch.attemptId}`, learner.token, {
          capability: "x".repeat(43),
          values: { "cmi.core.lesson_status": "passed" },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await call("PUT", `/v1/scorm/attempts/${launch.attemptId}`, owner.token, {
          capability: launch.capability,
          values: {},
        })
      ).statusCode,
    ).toBe(404);

    const progress = await call("PUT", `/v1/scorm/attempts/${launch.attemptId}`, learner.token, {
      capability: launch.capability,
      values: {
        "cmi.core.lesson_status": "incomplete",
        "cmi.core.lesson_location": "page-3",
        "cmi.suspend_data": "s=3",
      },
    });
    expect(progress.json().attempt).toMatchObject({ lessonStatus: "incomplete" });
    const again: ScormLaunch = (
      await call("POST", `/v1/learning-objects/${item.id}/scorm/launch`, learner.token, {})
    ).json();
    expect(again.cmi).toMatchObject({
      "cmi.core.entry": "resume",
      "cmi.core.lesson_location": "page-3",
      "cmi.suspend_data": "s=3",
    });

    // Below the mastery score it is failed, whatever the package says; above, passed and done.
    const failed = await call("PUT", `/v1/scorm/attempts/${launch.attemptId}`, learner.token, {
      capability: launch.capability,
      values: { "cmi.core.lesson_status": "completed", "cmi.core.score.raw": "50" },
    });
    expect(failed.json().attempt.lessonStatus).toBe("failed");
    const passed = await call("PUT", `/v1/scorm/attempts/${launch.attemptId}`, learner.token, {
      capability: launch.capability,
      values: {
        "cmi.core.lesson_status": "completed",
        "cmi.core.score.raw": "85",
        "cmi.core.session_time": "0000:05:00",
      },
      finish: true,
    });
    expect(passed.json().attempt).toMatchObject({ lessonStatus: "passed", score: { raw: 85 }, totalSeconds: 300 });
    const [done] = await ctx.services.sql<
      { status: string }[]
    >`select status from lo_progress where learning_object_id = ${item.id} and user_id = ${learner.user.id}`;
    expect(done?.status).toBe("completed");
  });

  it("removes the imported files if recording the package rolls back", async () => {
    const owner = await signup(ctx.app);
    const { module } = await draftCourse(ctx.app, owner.token);
    const item = (
      await call("POST", `/v1/modules/${module.id}/learning-objects`, owner.token, {
        type: "scorm",
        title: "Recording failure",
        durationSeconds: 1,
        skillTags: [],
      })
    ).json().learningObject;
    const put = ctx.services.store.put.bind(ctx.services.store);
    // The author removes this test item while its files are being written. The package insert then rolls back.
    const writes = vi.spyOn(ctx.services.store, "put").mockImplementationOnce(async (...args) => {
      const result = await put(...args);
      await ctx.services.sql`delete from learning_objects where id = ${item.id}`;
      return result;
    });
    try {
      const result = await ctx.app.inject({
        method: "POST",
        url: `/v1/learning-objects/${item.id}/scorm`,
        headers: { ...bearer(owner.token), "content-type": "application/zip" },
        payload: zip([
          { name: "imsmanifest.xml", data: manifest() },
          { name: "sco/index.html", data: "<p>Lesson</p>" },
        ]),
      });
      expect(result.statusCode).toBe(500);
      const keys = writes.mock.calls.map(([key]) => key);
      expect(keys).toHaveLength(2);
      expect(await Promise.all(keys.map((key) => ctx.services.store.size(key)))).toEqual([null, null]);
      expect(await ctx.services.sql`select id from scorm_packages where learning_object_id = ${item.id}`).toHaveLength(
        0,
      );
    } finally {
      writes.mockRestore();
    }
  });

  it("is off without a content host", async () => {
    const off = await createTestApp();
    try {
      const owner = await signup(off.app);
      const { module } = await draftCourse(off.app, owner.token);
      const item = (
        await off.app.inject({
          method: "POST",
          url: `/v1/modules/${module.id}/learning-objects`,
          headers: bearer(owner.token),
          payload: { type: "scorm", title: "x", durationSeconds: 1, skillTags: [] },
        })
      ).json().learningObject;
      const res = await off.app.inject({
        method: "POST",
        url: `/v1/learning-objects/${item.id}/scorm`,
        headers: { ...bearer(owner.token), "content-type": "application/zip" },
        payload: zip([{ name: "a", data: "b" }]),
      });
      expect(res.json().error).toBe("scorm_unavailable");
    } finally {
      await off.close();
    }
  });
});

describe("the lab's web preview on the content host", () => {
  it("is served only there, sandboxed and with its own policy", async () => {
    const page = await ctx.app.inject({ method: "GET", url: "/scorm/lab-preview", headers: { host: "content.test" } });
    expect(page.statusCode).toBe(200);
    expect(page.headers["content-type"]).toMatch(/^text\/html/);
    expect(page.body).toBe(LAB_PREVIEW_PAGE);
    const csp = String(page.headers["content-security-policy"]);
    expect(csp).toMatch(/^sandbox allow-scripts allow-modals allow-forms;/);
    expect(csp).not.toContain("allow-same-origin");
    // frame-ancestors lets the app frame it (browsers ignore the API's X-Frame-Options next to it).
    expect(csp).toContain("frame-ancestors ");
    // Not on the API's own host.
    expect((await ctx.app.inject({ method: "GET", url: "/scorm/lab-preview" })).statusCode).toBe(404);
  });

  it("is named in the portal context", async () => {
    expect((await ctx.app.inject({ url: "/v1/portal/context?host=localhost" })).json()).toMatchObject({
      contentUrl: CONTENT,
    });
  });
});
