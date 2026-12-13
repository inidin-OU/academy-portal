import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import type { AuthResponse } from "@academy/contracts";
import { bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { unzipStored } from "../src/interop/zip.js";
import { cmi5Handler } from "../src/modules/cmi5/completion.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const call = (user: AuthResponse | string, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(typeof user === "string" ? user : user.token),
    ...(payload ? { payload } : {}),
  });

/** An LMS with an xAPI LRS, as a cmi5 AU sees it: one-time fetch URLs, LaunchData, a statements endpoint. */
async function fakeLms(launchMode: "Normal" | "Browse" = "Normal", returnURL?: string) {
  const statements: Record<string, any>[] = [];
  const fetched = new Set<string>();
  let base = "";
  const server: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const url = new URL(req.url!, base);
      const json = (status: number, v: unknown) =>
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(v));
      if (url.pathname.startsWith("/fetch/")) {
        // cmi5 §8.2.3: a fetch URL works once.
        if (fetched.has(url.pathname)) return json(400, { "error-code": "1", "error-text": "already used" });
        fetched.add(url.pathname);
        return json(200, { "auth-token": Buffer.from("lms-user:lms-pass").toString("base64") });
      }
      const authed =
        req.headers.authorization === `Basic ${Buffer.from("lms-user:lms-pass").toString("base64")}` &&
        req.headers["x-experience-api-version"] === "1.0.3";
      if (!authed) return json(401, {});
      if (url.pathname === "/lrs/activities/state" && url.searchParams.get("stateId") === "LMS.LaunchData") {
        return json(200, {
          contextTemplate: {},
          launchMode,
          moveOn: "CompletedOrPassed",
          returnURL: returnURL ?? `${base}/return`,
        });
      }
      if (url.pathname === "/lrs/statements" && req.method === "POST") {
        statements.push(JSON.parse(body));
        return json(200, [randomUUID()]);
      }
      json(404, {});
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, statements, close: () => new Promise((r) => server.close(r)) };
}

async function exportedCourse() {
  const owner = await signup(ctx.app);
  const { course, module, lo: video } = await draftCourse(ctx.app, owner.token, "Kubernetes for LMS users");
  const quiz = (
    await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
      type: "quiz",
      title: "Check",
      content: {
        questions: [
          {
            id: "q1",
            prompt: "1+1?",
            options: [
              { id: "a", text: "2" },
              { id: "b", text: "3" },
            ],
            correctOptionIds: ["a"],
          },
        ],
      },
    })
  ).json().learningObject;
  expect((await call(owner, "POST", `/v1/courses/${course.id}/exports/cmi5`)).statusCode).toBe(409); // drafts are not exported
  await call(owner, "POST", `/v1/courses/${course.id}/publish`);
  const res = await call(owner, "POST", `/v1/courses/${course.id}/exports/cmi5`);
  expect(res.statusCode).toBe(200);
  expect(res.headers["content-type"]).toBe("application/zip");
  return { owner, course, video, quiz, zip: res.rawPayload, packageId: res.headers["x-cmi5-package"] as string };
}

function auUrl(xml: string, loId: string): string {
  const m = new RegExp(`<au id="[^"]*${loId}" moveOn="(\\w+)"[\\s\\S]*?<url>([^<]+)</url>`).exec(xml)!;
  return m[2]!.replace(/&amp;/g, "&");
}

async function launchAu(
  url: string,
  lms: { base: string },
  account = { homePage: "https://lms.example", name: "lars-42" },
) {
  const launch = new URL(url);
  const registration = randomUUID();
  launch.searchParams.set("endpoint", `${lms.base}/lrs/`);
  launch.searchParams.set("fetch", `${lms.base}/fetch/${randomUUID()}`);
  launch.searchParams.set("registration", registration);
  launch.searchParams.set("activityId", "https://lms.example/activities/au-1");
  launch.searchParams.set("actor", JSON.stringify({ objectType: "Agent", name: "Lars LMS", account }));
  const res = await ctx.app.inject({ method: "GET", url: launch.pathname + launch.search });
  return { res, registration };
}

describe("cmi5", () => {
  it("exports a valid package whose AUs point back to Academy", async () => {
    const { course, video, quiz, zip } = await exportedCourse();
    const files = unzipStored(zip);
    const xml = files.get("cmi5.xml")!.toString();
    expect(xml).toContain('<courseStructure xmlns="https://w3id.org/xapi/profiles/cmi5/v1/CourseStructure.xsd">');
    expect(xml).toContain('<langstring lang="en-US">Kubernetes for LMS users</langstring>');
    expect(xml).toMatch(new RegExp(`<au id="[^"]*${video.id}" moveOn="Completed"`));
    expect(xml).toMatch(new RegExp(`<au id="[^"]*${quiz.id}" moveOn="Passed"`));
    expect(auUrl(xml, quiz.id)).toMatch(new RegExp(`/v1/cmi5/launch\\?pkg=[0-9a-f-]{36}&au=${quiz.id}$`));
    expect(xml).toContain(course.id);
    // A standard unzip tool reads the archive too.
    const listing = execFileSync(
      "python3",
      [
        "-c",
        "import sys,zipfile,io; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); print(z.testzip(), z.namelist())",
      ],
      { input: zip },
    ).toString();
    expect(listing.trim()).toBe("None ['cmi5.xml']");
  });

  it("runs an AU session: launch, initialized, passed and completed, terminated", async () => {
    const lms = await fakeLms();
    try {
      const { owner, course, quiz, zip } = await exportedCourse();
      const xml = unzipStored(zip).get("cmi5.xml")!.toString();
      const { res, registration } = await launchAu(auUrl(xml, quiz.id), lms);
      expect(res.statusCode, res.body).toBe(302);
      const hash = await launchHash(res.headers.location as string);
      expect(hash.next).toBe(`/lms/${course.id}/${quiz.id}`);
      const me = (await call(hash.token!, "GET", "/v1/me")).json().user;
      expect(me).toMatchObject({ name: "Lars LMS", roles: ["student"] });
      // The AU shows the course in its design, as Academy itself does (ADR 0600).
      const shown = (await call(hash.token!, "GET", `/v1/courses/${course.id}`)).json().course;
      expect(shown.design.page.primary).toBe(shown.design.design.page.primary);

      expect(lms.statements.map((s) => s.verb.display["en-US"])).toEqual(["initialized"]);
      const init = lms.statements[0]!;
      expect(init.context).toMatchObject({
        registration,
        contextActivities: { category: [{ id: "https://w3id.org/xapi/cmi5/context/categories/cmi5" }] },
      });
      expect(init.context.extensions["https://w3id.org/xapi/cmi5/context/extensions/sessionid"]).toBe(hash.session);
      expect(init.actor.account).toEqual({ homePage: "https://lms.example", name: "lars-42" });

      // The learner passes the quiz in Academy; the cmi5 consumer reports it to the LMS.
      expect(
        (await call(hash.token!, "POST", `/v1/learning-objects/${quiz.id}/attempts`, { answers: { q1: ["a"] } })).json()
          .passed,
      ).toBe(true);
      await cmi5Handler(
        ctx.services.sql,
        ctx.services.kms,
      )({
        specversion: "1.0",
        id: randomUUID(),
        source: "t",
        type: "lo.completed",
        time: new Date().toISOString(),
        datacontenttype: "application/json",
        tenantid: owner.user.tenantId,
        data: { learningObjectId: quiz.id, courseId: course.id, userId: me.id },
      });
      expect(lms.statements.map((s) => s.verb.display["en-US"])).toEqual(["initialized", "passed", "completed"]);
      expect(lms.statements[1]).toMatchObject({ result: { success: true, score: { scaled: 1 } } });
      expect(lms.statements[1]!.result.duration).toMatch(/^PT\d+S$/);
      expect(lms.statements[2]!.context.contextActivities.category).toContainEqual({
        id: "https://w3id.org/xapi/cmi5/context/categories/moveon",
      });

      const end = await call(hash.token!, "POST", `/v1/cmi5/sessions/${hash.session}/terminate`);
      expect(end.json()).toEqual({ returnUrl: `${lms.base}/return` });
      expect(lms.statements.at(-1)!.verb.display["en-US"]).toBe("terminated");
      expect((await call(hash.token!, "POST", `/v1/cmi5/sessions/${hash.session}/terminate`)).statusCode).toBe(409);

      // The same LMS learner launching again keeps their Academy account.
      const again = await launchAu(auUrl(xml, quiz.id), lms);
      const token2 = (await launchHash(again.res.headers.location as string)).token!;
      expect((await call(token2, "GET", "/v1/me")).json().user.id).toBe(me.id);
    } finally {
      await lms.close();
    }
  });

  it("gives a launched guest's media cookie only its course's files", async () => {
    const lms = await fakeLms();
    try {
      const { owner, course, quiz, zip } = await exportedCourse();
      const other = (await draftCourse(ctx.app, owner.token, "Another course")).course;
      await call(owner, "POST", `/v1/courses/${other.id}/publish`);
      const handout = async (courseId: string, body: string) =>
        (
          await ctx.app.inject({
            method: "POST",
            url: `/v1/courses/${courseId}/files`,
            headers: {
              ...bearer(owner.token),
              "content-type": "application/octet-stream",
              "x-file-name": `${body}.txt`,
            },
            payload: body,
          })
        ).json().file.url as string;
      const own = await handout(course.id, "launched");
      const foreign = await handout(other.id, "foreign");
      const { res } = await launchAu(auUrl(unzipStored(zip).get("cmi5.xml")!.toString(), quiz.id), lms);
      const { token } = await launchHash(res.headers.location as string);
      // The guest's own media cookie, as the portal opens it after the launch.
      const opened = await call(token!, "POST", "/v1/media-session");
      expect(opened.statusCode, opened.body).toBe(200);
      const cookie = [opened.headers["set-cookie"] ?? []].flat()[0]!.split(";")[0]!;
      const read = (url: string, headers: Record<string, string>) => ctx.app.inject({ method: "GET", url, headers });
      const mine = await read(own, { cookie });
      expect(mine.statusCode).toBe(200);
      expect(mine.body).toBe("launched");
      // A valid link of another course of the same organisation: refused, also twice.
      for (let i = 0; i < 2; i++) {
        const theirs = await read(foreign, { cookie });
        expect(theirs.statusCode).toBe(403);
        expect(theirs.body).not.toContain("foreign");
      }
      expect((await read(foreign, bearer(token!))).statusCode).toBe(403);
      // The trainer reads both; nobody without a session reads either.
      for (const url of [own, foreign]) {
        expect((await read(url, bearer(owner.token))).statusCode).toBe(200);
        expect((await read(url, {})).statusCode).toBe(401);
      }
    } finally {
      await lms.close();
    }
  });

  it("does not report completion for browse launches, and stops working once revoked", async () => {
    const lms = await fakeLms("Browse");
    try {
      const { owner, course, video, zip, packageId } = await exportedCourse();
      const xml = unzipStored(zip).get("cmi5.xml")!.toString();
      const { res } = await launchAu(auUrl(xml, video.id), lms);
      const token = (await launchHash(res.headers.location as string)).token!;
      const me = (await call(token, "GET", "/v1/me")).json().user;
      await call(token, "PUT", `/v1/learning-objects/${video.id}/progress`, { completed: true });
      await cmi5Handler(
        ctx.services.sql,
        ctx.services.kms,
      )({
        specversion: "1.0",
        id: randomUUID(),
        source: "t",
        type: "lo.completed",
        time: new Date().toISOString(),
        datacontenttype: "application/json",
        tenantid: owner.user.tenantId,
        data: { learningObjectId: video.id, courseId: course.id, userId: me.id },
      });
      expect(lms.statements.map((s) => s.verb.display["en-US"])).toEqual(["initialized"]);

      expect((await call(owner, "GET", `/v1/courses/${course.id}/exports`)).json().exports[0]).toMatchObject({
        id: packageId,
        launches: 1,
        revokedAt: null,
      });
      expect((await call(owner, "DELETE", `/v1/cmi5/packages/${packageId}`)).statusCode).toBe(204);
      expect((await launchAu(auUrl(xml, video.id), lms)).res.statusCode).toBe(410);
    } finally {
      await lms.close();
    }
  });

  it("belongs to the LMS it was first launched from: another one can't name a learner", async () => {
    const lms = await fakeLms();
    const other = await fakeLms();
    try {
      const { quiz, zip } = await exportedCourse();
      const url = auUrl(unzipStored(zip).get("cmi5.xml")!.toString(), quiz.id);
      const first = await launchAu(url, lms);
      expect(first.res.statusCode, first.res.body).toBe(302);
      const learner = (await launchHash(first.res.headers.location as string)).token!;
      const me = (await call(learner, "GET", "/v1/me")).json().user;
      // A person an LMS made gets nothing that outlasts the launch.
      expect((await call(learner, "POST", "/v1/me/tokens", { name: "Agent" })).json().error).toBe("lms_guest");

      // Same package, same actor, an LMS of someone else's: refused before it is asked anything.
      const stolen = await launchAu(url, other);
      expect(stolen.res.statusCode).toBe(403);
      expect(stolen.res.json().error).toBe("cmi5_other_lms");
      expect(other.statements).toHaveLength(0);
      // Its own endpoint behind the right fetch address is refused too.
      const launch = new URL(url);
      for (const [k, v] of Object.entries({
        endpoint: `${other.base}/lrs/`,
        fetch: `${lms.base}/fetch/${randomUUID()}`,
        registration: randomUUID(),
        activityId: "https://lms.example/activities/au-1",
      }))
        launch.searchParams.set(k, v);
      launch.searchParams.set(
        "actor",
        JSON.stringify({ objectType: "Agent", account: { homePage: "https://lms.example", name: "lars-42" } }),
      );
      expect((await ctx.app.inject({ method: "GET", url: launch.pathname + launch.search })).statusCode).toBe(403);

      // The LMS it belongs to goes on working; a suspended membership gets no session from it.
      expect((await launchAu(url, lms)).res.statusCode).toBe(302);
      await ctx.services.sql`update users set suspended_at = now() where id = ${me.id}`;
      const suspended = await launchAu(url, lms);
      expect(suspended.res.statusCode).toBe(403);
      expect(suspended.res.json().error).toBe("membership_suspended");
    } finally {
      await lms.close();
      await other.close();
    }
  });

  it("sends the learner back to web addresses only", async () => {
    const lms = await fakeLms("Normal", "javascript:alert(document.domain)");
    try {
      const { quiz, zip } = await exportedCourse();
      const { res } = await launchAu(auUrl(unzipStored(zip).get("cmi5.xml")!.toString(), quiz.id), lms);
      const hash = await launchHash(res.headers.location as string);
      const end = await call(hash.token!, "POST", `/v1/cmi5/sessions/${hash.session}/terminate`);
      expect(end.json()).toEqual({ returnUrl: null });
    } finally {
      await lms.close();
    }
  });
});

describe("return addresses from an LMS", () => {
  it("are web addresses, plain http only outside production", async () => {
    const { webReturnUrl } = await import("../src/interop/return-url.js");
    expect(webReturnUrl("https://lms.example/return?x=1", "production")).toBe("https://lms.example/return?x=1");
    expect(webReturnUrl("http://lms.example/return", "production")).toBeNull();
    expect(webReturnUrl("http://localhost:8080/return", "development")).toBe("http://localhost:8080/return");
    for (const v of ["javascript:alert(1)", " JAVASCRIPT:alert(1)", "data:text/html,x", "/relative", "", 42, null])
      expect(webReturnUrl(v, "development")).toBeNull();
  });

  it("never hands one LMS's learner to another LMS that names the same agent", async () => {
    const lmsA = await fakeLms();
    const lmsB = await fakeLms();
    try {
      const { owner, course, quiz, zip } = await exportedCourse();
      // A second export of the same course, bound to another LMS: what anyone who teaches can make.
      const again = await call(owner, "POST", `/v1/courses/${course.id}/exports/cmi5`);
      expect(again.statusCode).toBe(200);
      const urlA = auUrl(unzipStored(zip).get("cmi5.xml")!.toString(), quiz.id);
      const urlB = auUrl(unzipStored(again.rawPayload).get("cmi5.xml")!.toString(), quiz.id);
      const userOf = async (url: string, lms: { base: string }) => {
        const { res } = await launchAu(url, lms);
        expect(res.statusCode, res.body).toBe(302);
        const { token } = await launchHash(res.headers.location as string);
        return (await call(token!, "GET", "/v1/me")).json().user.id as string;
      };
      const learner = await userOf(urlA, lmsA);
      expect(await userOf(urlA, lmsA)).toBe(learner);
      const impostor = await userOf(urlB, lmsB);
      expect(impostor).not.toBe(learner);
      // Every launch is on record with its LMS.
      const audits = await ctx.services.sql<{ details: { lmsOrigin: string; created: boolean } }[]>`
        select details from audit_log where tenant_id = ${owner.user.tenantId} and action = 'cmi5.launched' order by seq`;
      expect(audits.map((a) => a.details.created)).toEqual([true, false, true]);
      expect(new Set(audits.map((a) => a.details.lmsOrigin)).size).toBe(2);
    } finally {
      await lmsA.close();
      await lmsB.close();
    }
  });
});

/** The fragment of a launch's redirect, with the session its one-time ticket is redeemed for. */
async function launchHash(location: string): Promise<Record<string, string>> {
  const hash = Object.fromEntries(new URLSearchParams(new URL(location).hash.slice(1)));
  expect(hash.token).toBeUndefined();
  const res = await ctx.app.inject({ method: "POST", url: "/v1/launch/redeem", payload: { ticket: hash.ticket } });
  expect(res.statusCode, res.body).toBe(200);
  return { ...hash, token: res.json().token };
}
