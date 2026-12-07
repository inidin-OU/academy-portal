import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CreativeProjectDetail, CreativeSpace } from "@academy/contracts";
import {
  bearer,
  createTestApp,
  operatorSession,
  consoleStandIn,
  type ConsoleStandIn,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";
import { creativeActor, withCreative } from "../src/modules/creative/access.js";
import type { Claims } from "../src/auth/plugin.js";
let ctx: TestContext,
  admin: ConsoleStandIn,
  trainer: AuthResponse,
  student: AuthResponse,
  peer: AuthResponse,
  other: AuthResponse,
  logistics: AuthResponse,
  space: CreativeSpace;
const IP = "198.51.100.42";
const call = (u: AuthResponse, method: "GET" | "POST" | "PATCH" | "PUT", url: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(u.token),
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
const base = () => "/v1/creative/spaces/" + space.id;
const member = async (u: AuthResponse) =>
  (await call(u, "GET", base())).json().members.find((m: { me: boolean }) => m.me).id as string;
async function invite(u: AuthResponse, role = "student") {
  expect((await call(trainer, "POST", base() + "/members", { email: u.user.email, role })).statusCode).toBe(201);
  expect((await call(u, "POST", base() + "/accept")).statusCode).toBe(200);
}
async function create() {
  const project = await call(trainer, "POST", base() + "/projects", {
    title: "Product design",
    briefing: "Design a reusable object.",
  });
  expect(project.statusCode, project.body).toBe(201);
  const id = project.json().project.id as string,
    url = base() + "/projects/" + id;
  const task = await call(trainer, "POST", url + "/tasks", {
    title: "First study",
    description: "Submit one fixed version.",
    reviewerId: await member(trainer),
    dueAt: new Date(Date.now() - 1000).toISOString(),
  });
  expect(task.statusCode, task.body).toBe(201);
  return { url, data: task.json() as CreativeProjectDetail };
}
async function version() {
  const d = await call(student, "POST", base() + "/artifacts", { kind: "document", title: "Private submission" });
  expect(d.statusCode, d.body).toBe(201);
  const artifact = d.json().artifact;
  const v = await call(student, "POST", base() + "/artifacts/" + artifact.id + "/versions", { revision: 1 });
  expect(v.statusCode, v.body).toBe(201);
  return { artifactId: artifact.id as string, versionId: v.json().version.id as string };
}
beforeAll(async () => {
  ctx = await createTestApp();
  admin = consoleStandIn(ctx);
  const people = await Promise.all(
    Array.from({ length: 5 }, () => operatorSession(ctx, uniqueSlug("project") + "@creative.test", IP)),
  );
  [trainer, student, peer, other, logistics] = [people[0]!, people[1]!, people[2]!, people[3]!, people[4]!];
  await admin.creative(true);
  for (const u of [trainer, other]) expect((await admin.trainer(u.user.email, true)).statusCode).toBe(200);
  const room = await call(trainer, "POST", "/v1/creative/spaces", {
    scope: "platform",
    kind: "class",
    title: "Project class",
  });
  expect(room.statusCode, room.body).toBe(201);
  space = room.json().space;
  await invite(student);
  await invite(peer);
  await invite(other, "trainer");
  await invite(logistics, "logistics");
}, 60000);
afterAll(async () => {
  if (ctx && admin) await admin.creative(false);
  await ctx?.close();
});
describe("Creative projects and deliberate submissions", () => {
  it("shares briefings with creative members while restricting management and scope", async () => {
    const { url, data } = await create();
    expect((await call(student, "GET", url)).json().project.briefing).toBe("Design a reusable object.");
    expect((await call(student, "POST", base() + "/projects", { title: "No" })).statusCode).toBe(403);
    for (const u of [logistics]) expect((await call(u, "GET", url)).statusCode).toBe(404);
    expect(
      (await call(peer, "POST", url + "/tasks", { title: "No", reviewerId: await member(trainer) })).statusCode,
    ).toBe(403);
    const a = await creativeActor(ctx.services.sql, ctx.app.jwt.verify<Claims>(logistics.token));
    expect(
      await withCreative(ctx.services.sql, a, (tx) => tx`select id from creative_projects where id=${data.project.id}`),
    ).toHaveLength(0);
    expect(
      (await call(trainer, "POST", url + "/tasks", { title: "Wrong reviewer", reviewerId: await member(student) }))
        .statusCode,
    ).toBe(409);
  });
  it("requires explicit fixed-version sharing and makes retries idempotent without exposing drafts or peers", async () => {
    const { url, data } = await create(),
      v = await version(),
      task = data.tasks[0]!,
      target = url + "/tasks/" + task.id + "/submissions";
    const body = {
      requestId: randomUUID(),
      versionId: v.versionId,
      reviewerId: task.reviewerId,
      reflection: "I chose this hierarchy.",
      shareWithReviewer: true,
    };
    expect((await call(student, "POST", target, { ...body, shareWithReviewer: false })).statusCode).toBe(400);
    expect((await call(peer, "POST", target, body)).statusCode).toBe(403);
    const results = await Promise.all([call(student, "POST", target, body), call(student, "POST", target, body)]);
    for (const r of results) expect(r.statusCode, r.body).toBe(201);
    const submissions = results[1]!.json().submissions;
    expect(submissions).toHaveLength(1);
    expect(submissions[0]).toMatchObject({
      late: true,
      status: "submitted",
      reflection: body.reflection,
      versionId: v.versionId,
    });
    expect((await call(student, "POST", target, { ...body, reflection: "Changed request" })).statusCode).toBe(409);
    expect((await call(trainer, "GET", base() + "/reviews/" + v.versionId)).statusCode).toBe(200);
    expect((await call(trainer, "GET", base() + "/artifacts/" + v.artifactId)).statusCode).toBe(404);
    for (const u of [peer, other]) expect((await call(u, "GET", url)).json().submissions).toHaveLength(0);
    const a = await creativeActor(ctx.services.sql, ctx.app.jwt.verify<Claims>(peer.token));
    expect(
      await withCreative(ctx.services.sql, a, (tx) => tx`select id from creative_submissions where task_id=${task.id}`),
    ).toHaveLength(0);
  });
  it("allows only the named reviewer to evaluate and keeps submission content immutable", async () => {
    const { url, data } = await create(),
      v = await version(),
      task = data.tasks[0]!,
      target = url + "/tasks/" + task.id + "/submissions";
    const r = await call(student, "POST", target, {
      requestId: randomUUID(),
      versionId: v.versionId,
      reviewerId: task.reviewerId,
      reflection: "A deliberate choice.",
      shareWithReviewer: true,
    });
    expect(r.statusCode, r.body).toBe(201);
    const s = r.json().submissions[0],
      path = target + "/" + s.id;
    expect(
      (await call(student, "PATCH", path, { revision: 1, decision: "accepted", feedback: "My own approval" }))
        .statusCode,
    ).toBe(403);
    expect(
      (await call(other, "PATCH", path, { revision: 1, decision: "accepted", feedback: "Not my submission" }))
        .statusCode,
    ).toBe(404);
    const reviewed = await call(trainer, "PATCH", path, {
      revision: 1,
      decision: "revise",
      feedback: "Make the contrast clearer.",
    });
    expect(reviewed.statusCode, reviewed.body).toBe(200);
    expect(reviewed.json().submissions[0]).toMatchObject({
      revision: 2,
      status: "revise",
      feedback: "Make the contrast clearer.",
    });
    expect(
      (await call(trainer, "PATCH", path, { revision: 1, decision: "accepted", feedback: "Stale" })).statusCode,
    ).toBe(409);
    const a = await creativeActor(ctx.services.sql, ctx.app.jwt.verify<Claims>(student.token));
    await expect(
      withCreative(
        ctx.services.sql,
        a,
        (tx) => tx`update creative_submissions set reflection='rewritten' where id=${s.id}`,
      ),
    ).rejects.toMatchObject({ code: "AC004" });
    const withdrawn = await call(student, "POST", path + "/withdraw", { revision: 2 });
    expect(withdrawn.statusCode, withdrawn.body).toBe(200);
    expect(
      (await call(trainer, "PATCH", path, { revision: 3, decision: "accepted", feedback: "Too late" })).statusCode,
    ).toBe(409);
    // Withdrawal is independent of a clearly visible ordinary version grant.
    expect((await call(trainer, "GET", base() + "/reviews/" + v.versionId)).statusCode).toBe(200);
  });
  it("does not broaden past submissions when a task gets a new reviewer or due date", async () => {
    const { url, data } = await create(),
      v = await version(),
      task = data.tasks[0]!,
      target = url + "/tasks/" + task.id + "/submissions";
    const body = {
      requestId: randomUUID(),
      versionId: v.versionId,
      reviewerId: task.reviewerId,
      reflection: "First attempt",
      shareWithReviewer: true,
    };
    const submitted = await call(student, "POST", target, body);
    expect(submitted.statusCode, submitted.body).toBe(201);
    const original = submitted.json().submissions[0],
      reviewerId = await member(other);
    const changed = await call(trainer, "PATCH", url + "/tasks/" + task.id, {
      revision: 1,
      title: task.title,
      description: task.description,
      reviewerId,
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      closed: false,
    });
    expect(changed.statusCode, changed.body).toBe(200);
    expect((await call(other, "GET", url)).json().submissions).toHaveLength(0);
    expect((await call(other, "GET", base() + "/reviews/" + v.versionId)).statusCode).toBe(404);
    expect((await call(student, "GET", url)).json().submissions[0]).toMatchObject({
      dueAtSubmission: original.dueAtSubmission,
      late: true,
      reviewerId: task.reviewerId,
    });
    expect((await call(student, "POST", target, { ...body, requestId: randomUUID() })).statusCode).toBe(409);
    expect((await call(student, "POST", target, { ...body, requestId: randomUUID(), reviewerId })).statusCode).toBe(
      201,
    );
    expect((await call(other, "GET", base() + "/reviews/" + v.versionId)).statusCode).toBe(200);
  });
  it("honours version revocation and prevents reviews of inaccessible content", async () => {
    const { url, data } = await create(),
      v = await version(),
      task = data.tasks[0]!,
      target = url + "/tasks/" + task.id + "/submissions";
    const r = await call(student, "POST", target, {
      requestId: randomUUID(),
      versionId: v.versionId,
      reviewerId: task.reviewerId,
      reflection: "Private version",
      shareWithReviewer: true,
    });
    expect(r.statusCode, r.body).toBe(201);
    const s = r.json().submissions[0];
    const review = (await call(student, "GET", base() + "/reviews/" + v.versionId)).json();
    expect(
      (
        await call(student, "PUT", base() + "/reviews/" + v.versionId + "/sharing", {
          revision: review.sharing.revision,
          members: [],
        })
      ).statusCode,
    ).toBe(200);
    const visible = (await call(trainer, "GET", url)).json().submissions[0];
    expect(visible).toMatchObject({
      versionAccessible: false,
      canReview: false,
      versionTitle: null,
      versionNumber: null,
    });
    expect(
      (
        await call(trainer, "PATCH", target + "/" + s.id, {
          revision: 1,
          decision: "accepted",
          feedback: "Cannot inspect it",
        })
      ).statusCode,
    ).toBe(403);
  });
  it("rejects a reviewer whose teaching authority has been revoked", async () => {
    const { url, data } = await create(),
      task = data.tasks[0]!,
      reviewerId = await member(other),
      v = await version();
    expect(
      (
        await call(trainer, "PATCH", url + "/tasks/" + task.id, {
          revision: 1,
          title: task.title,
          description: task.description,
          reviewerId,
          dueAt: null,
          closed: false,
        })
      ).statusCode,
    ).toBe(200);
    expect((await admin.trainer(other.user.email, false)).statusCode).toBe(200);
    expect((await call(student, "GET", url)).json().tasks[0].reviewerAvailable).toBe(false);
    const denied = await call(student, "POST", url + "/tasks/" + task.id + "/submissions", {
      requestId: randomUUID(),
      versionId: v.versionId,
      reviewerId,
      reflection: "",
      shareWithReviewer: true,
    });
    expect(denied.statusCode, denied.body).toBe(409);
    expect((await admin.trainer(other.user.email, true)).statusCode).toBe(200);
  });
  it("blocks new work in closed projects and respects membership revocation", async () => {
    const { url, data } = await create(),
      v = await version(),
      task = data.tasks[0]!,
      target = url + "/tasks/" + task.id + "/submissions";
    const body = {
      requestId: randomUUID(),
      versionId: v.versionId,
      reviewerId: task.reviewerId,
      reflection: "",
      shareWithReviewer: true,
    };
    const archived = await call(trainer, "PATCH", url, {
      revision: 1,
      title: data.project.title,
      briefing: data.project.briefing,
      dueAt: null,
      archived: true,
    });
    expect(archived.statusCode, archived.body).toBe(200);
    expect((await call(student, "POST", target, body)).statusCode).toBe(409);
    expect((await call(trainer, "POST", url + "/tasks", { title: "No", reviewerId: task.reviewerId })).statusCode).toBe(
      409,
    );
    expect(
      (
        await call(trainer, "PATCH", url, {
          revision: 2,
          title: data.project.title,
          briefing: data.project.briefing,
          dueAt: null,
          archived: false,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await call(trainer, "PATCH", base() + "/members/" + (await member(student)), { role: "student", active: false }))
        .statusCode,
    ).toBe(200);
    expect((await call(student, "GET", url)).statusCode).toBe(404);
    expect((await call(student, "POST", target, body)).statusCode).toBe(404);
  });
});
