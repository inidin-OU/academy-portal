import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { topics, type AuthResponse, type CoursePath, type DiagnosticStep } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, waitMs, type TestContext } from "./helpers.js";
import { StreamConsumer } from "../src/events/bus.js";
import { OutboxRelay } from "../src/events/relay.js";
import { adaptivityHandler } from "../src/adaptive/consumer.js";
import type { Delivery } from "../src/realtime/hub.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const silent = { error: () => {} };

const question = (id: string, correct: string) => ({
  id,
  prompt: `Question ${id}`,
  options: ["a", "b", "c"].map((o) => ({ id: o, text: `Option ${o}` })),
  correctOptionIds: [correct],
  explanation: `Because ${correct}`,
});

const call = (
  user: AuthResponse,
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  payload?: object,
  headers: Record<string, string> = {},
) => ctx.app.inject({ method, url, headers: { ...bearer(user.token), ...headers }, ...(payload ? { payload } : {}) });

/**
 * A course authored "backwards": Ingress material first, Pods last, plus an
 * untagged intro. The skill graph says Pods → Services → Ingress.
 */
async function kubernetesCourse() {
  const owner = await signup(ctx.app);
  const learner = await addUser(ctx.app, owner, "student");
  const course = (await call(owner, "POST", "/v1/courses", { title: "Kubernetes", summary: "All of it" })).json()
    .course;
  const module = (await call(owner, "POST", `/v1/courses/${course.id}/modules`, { title: "Everything" })).json().module;
  const add = async (payload: object) =>
    (await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, payload)).json().learningObject;
  const intro = await add({ type: "reading", title: "Intro", content: { body: "Welcome" } });
  const ingressReading = await add({
    type: "reading",
    title: "Ingress explained",
    skillTags: ["k8s.ingress"],
    content: { body: "Ingress" },
  });
  const ingressQuiz = await add({
    type: "quiz",
    title: "Ingress quiz",
    skillTags: ["k8s.ingress"],
    content: { questions: [question("i1", "a")] },
  });
  const servicesQuiz = await add({
    type: "quiz",
    title: "Services quiz",
    skillTags: ["k8s.services"],
    content: { questions: [question("s1", "b")] },
  });
  const podsQuiz = await add({
    type: "quiz",
    title: "Pods quiz",
    skillTags: ["k8s.pods"],
    content: { questions: [question("p1", "c")] },
  });
  const video = await add({ type: "video", title: "Pods video", durationSeconds: 30, skillTags: ["k8s.pods"] });
  await call(owner, "POST", `/v1/courses/${course.id}/publish`);

  const skills = (await call(owner, "GET", "/v1/skills")).json().skills as { id: string; key: string; name: string }[];
  const id = (key: string) => skills.find((s) => s.key === key)!.id;
  expect(
    (await call(owner, "POST", `/v1/skills/${id("k8s.services")}/prerequisites`, { prerequisiteId: id("k8s.pods") }))
      .statusCode,
  ).toBe(204);
  expect(
    (await call(owner, "POST", `/v1/skills/${id("k8s.ingress")}/prerequisites`, { prerequisiteId: id("k8s.services") }))
      .statusCode,
  ).toBe(204);
  return { owner, learner, course, intro, ingressReading, ingressQuiz, servicesQuiz, podsQuiz, video, skills, id };
}

const pathOf = async (user: AuthResponse, courseId: string) =>
  (await call(user, "GET", `/v1/courses/${courseId}/path`)).json().path as CoursePath;

describe("skill graph", () => {
  it("creates skills from content tags and rejects cycles", async () => {
    const k = await kubernetesCourse();
    expect(k.skills.map((s) => [s.key, s.name])).toEqual([
      ["k8s.ingress", "K8s Ingress"],
      ["k8s.pods", "K8s Pods"],
      ["k8s.services", "K8s Services"],
    ]);
    const graph = (await call(k.learner, "GET", "/v1/skills")).json().skills;
    expect(graph.find((s: { key: string }) => s.key === "k8s.ingress").prerequisiteIds).toEqual([k.id("k8s.services")]);

    // Pods → Services → Ingress, so Pods cannot build on Ingress.
    const cycle = await call(k.owner, "POST", `/v1/skills/${k.id("k8s.pods")}/prerequisites`, {
      prerequisiteId: k.id("k8s.ingress"),
    });
    expect(cycle.statusCode).toBe(409);
    expect(cycle.json().error).toBe("cycle");
    expect(
      (
        await call(k.owner, "POST", `/v1/skills/${k.id("k8s.pods")}/prerequisites`, {
          prerequisiteId: k.id("k8s.pods"),
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await call(k.learner, "POST", `/v1/skills/${k.id("k8s.pods")}/prerequisites`, {
          prerequisiteId: k.id("k8s.services"),
        })
      ).statusCode,
    ).toBe(403);

    // Another tenant cannot see or link these skills.
    const other = await signup(ctx.app);
    expect((await call(other, "GET", "/v1/skills")).json().skills).toEqual([]);
    expect(
      (
        await call(other, "POST", `/v1/skills/${k.id("k8s.pods")}/prerequisites`, {
          prerequisiteId: k.id("k8s.services"),
        })
      ).statusCode,
    ).toBe(404);

    expect(
      (await call(k.owner, "DELETE", `/v1/skills/${k.id("k8s.ingress")}/prerequisites/${k.id("k8s.services")}`))
        .statusCode,
    ).toBe(204);
    const after = (await call(k.owner, "GET", "/v1/skills")).json().skills;
    expect(after.find((s: { key: string }) => s.key === "k8s.ingress").prerequisiteIds).toEqual([]);
  });
});

describe("adaptive path", () => {
  it("orders foundations first, whatever the authored order", async () => {
    const k = await kubernetesCourse();
    const path = await pathOf(k.learner, k.course.id);
    expect(path.items.map((i) => i.title)).toEqual([
      "Intro",
      "Pods quiz",
      "Pods video",
      "Services quiz",
      "Ingress explained",
      "Ingress quiz",
    ]);
    expect(path.items.every((i) => i.reason === "next")).toBe(true);
    expect(path.items.find((i) => i.title === "Services quiz")!.detail).toBe("Builds on K8s Pods");
    expect(path.mastery.map((m) => m.key).sort()).toEqual(["k8s.ingress", "k8s.pods", "k8s.services"]);
  });

  it("re-plans from quiz evidence within 2 s, end to end over the event bus", async () => {
    const k = await kubernetesCourse();
    const inbox = topics.user(k.learner.user.tenantId, k.learner.user.id);
    // When each mastery message arrived: a re-plan's time is measured from the attempt that caused it.
    const masteryAt: number[] = [];
    const listener = (m: Delivery) => {
      if (m.op === "message" && (m.data as { kind: string }).kind === "mastery") masteryAt.push(Date.now());
    };
    await ctx.services.hub.subscribe(inbox, listener);
    const conn = ctx.services.redis.duplicate();
    const consumer = new StreamConsumer(conn, {
      group: `adaptivity-test-${Date.now()}`,
      consumer: "c1",
      topics: ["assessment.v1"],
      handler: adaptivityHandler(ctx.services.sql, ctx.services.hub),
      log: silent,
    });
    // Earlier files of this worker left their events in the outbox (no relay runs in the tests): published before the
    // group starts at the stream's end, they never reach it, and the 2 s are this test's own events (ADR 0005), not
    // a backlog that grows with whatever ran before.
    const relay = new OutboxRelay(ctx.services.sql, ctx.services.publisher, silent, { batchSize: 1000 });
    for (;;) if ((await relay.publishBatch()) === 0) break;
    await consumer.start();
    relay.start();
    try {
      /*
       * The 2 s are the re-plan's: from an attempt on record to its mastery message, through the outbox,
       * the stream and the handler. They used to include the three attempts' own requests and the path's,
       * which took 1.8-1.9 s of the 2 s in green CI runs and about 10 s on a loaded host.
       */
      const recorded: number[] = [];
      // Passing the Pods quiz three times in a row is strong evidence of mastery.
      for (let i = 0; i < 3; i++) {
        const res = await call(k.learner, "POST", `/v1/learning-objects/${k.podsQuiz.id}/attempts`, {
          answers: { p1: ["c"] },
        });
        expect(res.statusCode).toBe(201);
        recorded.push(Date.now());
      }
      await expect.poll(() => masteryAt.length, { timeout: waitMs(2000), interval: 20 }).toBe(3);
      const slowest = Math.max(...masteryAt.map((at, i) => at - recorded[i]!));
      expect(slowest, `re-plans took ${masteryAt.map((at, i) => at - recorded[i]!).join(", ")} ms`).toBeLessThan(2000);
      const path = await pathOf(k.learner, k.course.id);

      const pods = path.mastery.find((m) => m.key === "k8s.pods")!;
      expect(pods).toMatchObject({ mastered: true, evidenceCount: 3 });
      expect(new Date(pods.dueAt!).getTime()).toBeGreaterThan(Date.now());
      // Pods is mastered: the video becomes optional and Services no longer waits on it.
      expect(path.items.find((i) => i.title === "Pods video")).toMatchObject({ reason: "optional" });
      expect(path.items.find((i) => i.title === "Services quiz")!.detail).toBe("K8s Services: 25% mastered");
      expect(path.items.some((i) => i.title === "Pods quiz")).toBe(false);
    } finally {
      await relay.stop();
      await consumer.stop();
      conn.disconnect();
      await ctx.services.hub.unsubscribe(inbox, listener);
    }
  });

  it("counts a redelivered event once", async () => {
    const k = await kubernetesCourse();
    const handler = adaptivityHandler(ctx.services.sql, ctx.services.hub);
    const event = {
      specversion: "1.0" as const,
      id: `evt-${Date.now()}`,
      source: "test",
      type: "assessment.scored",
      time: new Date().toISOString(),
      datacontenttype: "application/json" as const,
      tenantid: k.learner.user.tenantId,
      data: {
        learningObjectId: k.podsQuiz.id,
        userId: k.learner.user.id,
        kind: "quiz",
        score: 1,
        passed: true,
        skillTags: ["k8s.pods", "not.a.skill"],
      },
    };
    await handler(event);
    await handler(event);
    const mastery = (await call(k.learner, "GET", "/v1/me/mastery")).json().mastery;
    expect(mastery).toEqual([expect.objectContaining({ key: "k8s.pods", evidenceCount: 1 })]);
  });

  it("puts due reviews first, on the course path and on today's plan", async () => {
    const k = await kubernetesCourse();
    await call(k.learner, "PUT", `/v1/learning-objects/${k.intro.id}/progress`, { completed: true });
    expect(
      (await call(k.learner, "GET", "/v1/me/plan")).json().plan.items.map((i: { title: string }) => i.title),
    ).toEqual(["Pods quiz", "Pods video"]);

    await ctx.app.inject({
      method: "POST",
      url: `/v1/learning-objects/${k.podsQuiz.id}/attempts`,
      headers: bearer(k.learner.token),
      payload: { answers: { p1: ["c"] } },
    });
    await adaptivityHandler(
      ctx.services.sql,
      ctx.services.hub,
    )({
      specversion: "1.0",
      id: `evt-review-${Date.now()}`,
      source: "test",
      type: "assessment.scored",
      time: new Date().toISOString(),
      datacontenttype: "application/json",
      tenantid: k.learner.user.tenantId,
      data: {
        learningObjectId: k.podsQuiz.id,
        userId: k.learner.user.id,
        kind: "quiz",
        score: 1,
        passed: true,
        skillTags: ["k8s.pods"],
      },
    });
    // Time passes: the review falls due.
    await ctx.services.sql`update mastery set due_at = now() - interval '1 hour' where user_id = ${k.learner.user.id}`;

    const path = await pathOf(k.learner, k.course.id);
    expect(path.items[0]).toMatchObject({ title: "Pods quiz", reason: "review", detail: "Review due: K8s Pods" });
    const plan = (await call(k.learner, "GET", "/v1/me/plan")).json().plan.items;
    expect(plan[0]).toMatchObject({ title: "Pods quiz", reason: "review", courseTitle: "Kubernetes" });
    expect(plan.filter((i: { reason: string }) => i.reason === "next")).toHaveLength(2);
  });
});

describe("placement diagnostic", () => {
  const start = async (user: AuthResponse, courseId: string) => {
    const res = await call(user, "POST", `/v1/courses/${courseId}/diagnostic`);
    expect(res.statusCode, res.body).toBe(201);
    return res.json().step as DiagnosticStep;
  };
  const answer = async (user: AuthResponse, step: DiagnosticStep, optionIds: string[]) =>
    (await call(user, "POST", `/v1/diagnostics/${step.sessionId}/answer`, { optionIds })).json().step as DiagnosticStep;

  it("probes foundations first and skips what builds on a gap", async () => {
    const k = await kubernetesCourse();
    const first = await start(k.learner, k.course.id);
    expect(first).toMatchObject({ done: false, progress: { answered: 0, remaining: 3 } });
    expect(first.question).toMatchObject({ id: "p1", skillName: "K8s Pods" });
    expect(JSON.stringify(first)).not.toMatch(/correctOptionIds|explanation/);

    const done = await answer(k.learner, first, ["a"]);
    expect(done.done).toBe(true);
    expect(done.placement).toEqual([
      { skillKey: "k8s.pods", name: "K8s Pods", result: "learning" },
      { skillKey: "k8s.services", name: "K8s Services", result: "skipped" },
      { skillKey: "k8s.ingress", name: "K8s Ingress", result: "skipped" },
    ]);
    expect(
      (await call(k.learner, "POST", `/v1/diagnostics/${first.sessionId}/answer`, { optionIds: ["a"] })).statusCode,
    ).toBe(409);
    expect(
      (await call(k.owner, "POST", `/v1/diagnostics/${first.sessionId}/answer`, { optionIds: ["a"] })).statusCode,
    ).toBe(404);
  });

  it("lets a learner test out of what they know", async () => {
    const k = await kubernetesCourse();
    let step = await start(k.learner, k.course.id);
    for (const correct of ["c", "b", "a"]) step = await answer(k.learner, step, [correct]);
    expect(step.done).toBe(true);
    expect(step.placement.map((p) => p.result)).toEqual(["known", "known", "known"]);

    const path = await pathOf(k.learner, k.course.id);
    expect(path.mastery.every((m) => m.mastered)).toBe(true);
    expect(path.items.map((i) => [i.title, i.reason])).toEqual([
      ["Intro", "next"],
      ["Pods quiz", "optional"],
      ["Pods video", "optional"],
      ["Services quiz", "optional"],
      ["Ingress explained", "optional"],
      ["Ingress quiz", "optional"],
    ]);
  });

  it("needs tagged quiz questions", async () => {
    const owner = await signup(ctx.app);
    const course = (await call(owner, "POST", "/v1/courses", { title: "Empty", summary: "" })).json().course;
    expect((await call(owner, "POST", `/v1/courses/${course.id}/diagnostic`)).statusCode).toBe(409);
  });
});

describe("offline replay", () => {
  it("applies a replayed write once and returns the first response", async () => {
    const k = await kubernetesCourse();
    const key = { "idempotency-key": `offline-${Date.now()}-attempt` };
    const first = await call(
      k.learner,
      "POST",
      `/v1/learning-objects/${k.servicesQuiz.id}/attempts`,
      { answers: { s1: ["b"] } },
      key,
    );
    const replay = await call(
      k.learner,
      "POST",
      `/v1/learning-objects/${k.servicesQuiz.id}/attempts`,
      { answers: { s1: ["b"] } },
      key,
    );
    expect(first.statusCode).toBe(201);
    expect(replay.statusCode).toBe(201);
    expect(replay.headers["idempotent-replay"]).toBe("true");
    expect(replay.json().attemptId).toBe(first.json().attemptId);
    const [row] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from quiz_attempts where user_id = ${k.learner.user.id}`;
    expect(row!.n).toBe(1);

    const reused = await call(
      k.learner,
      "PUT",
      `/v1/learning-objects/${k.intro.id}/progress`,
      { completed: true },
      key,
    );
    expect(reused.statusCode).toBe(422);
    expect(
      (
        await call(
          k.learner,
          "PUT",
          `/v1/learning-objects/${k.intro.id}/progress`,
          { completed: true },
          { "idempotency-key": "bad key" },
        )
      ).statusCode,
    ).toBe(400);
    // Keys belong to a user: someone else's identical key is a fresh request.
    const other = await addUser(ctx.app, k.owner, "student");
    const theirs = await call(
      other,
      "POST",
      `/v1/learning-objects/${k.servicesQuiz.id}/attempts`,
      { answers: { s1: ["a"] } },
      key,
    );
    expect(theirs.json().attemptId).not.toBe(first.json().attemptId);
  });
});

describe("analytics", () => {
  it("reports funnel, item difficulty, skill gaps, drop-off and learners at risk", async () => {
    const k = await kubernetesCourse();
    const second = await addUser(ctx.app, k.owner, "student");
    // Learner 1 watches the first 20 s of the video twice (overlapping reports) and passes Pods.
    const w = await call(k.learner, "PUT", `/v1/learning-objects/${k.video.id}/watch`, { buckets: [0, 1, 2] });
    expect(w.statusCode, w.body).toBe(200);
    await call(k.learner, "PUT", `/v1/learning-objects/${k.video.id}/watch`, { buckets: [2, 3] });
    await call(k.learner, "POST", `/v1/learning-objects/${k.podsQuiz.id}/attempts`, { answers: { p1: ["c"] } });
    await call(k.learner, "PUT", `/v1/learning-objects/${k.intro.id}/progress`, { completed: true });
    // Learner 2 watches 5 s, fails Pods twice, and went quiet two weeks ago.
    await call(second, "PUT", `/v1/learning-objects/${k.video.id}/watch`, { buckets: [0] });
    for (let i = 0; i < 2; i++)
      await call(second, "POST", `/v1/learning-objects/${k.podsQuiz.id}/attempts`, { answers: { p1: ["a"] } });
    await ctx.services
      .sql`update quiz_attempts set created_at = now() - interval '14 days' + interval '1 hour' where user_id = ${second.user.id}`;
    await ctx.services
      .sql`update lo_progress set updated_at = now() - interval '14 days' where user_id = ${second.user.id}`;
    expect(
      (await call(k.learner, "PUT", `/v1/learning-objects/${k.intro.id}/watch`, { buckets: [0] })).statusCode,
    ).toBe(400);

    expect((await call(k.learner, "GET", `/v1/analytics/courses/${k.course.id}`)).statusCode).toBe(403);
    const res = await call(k.owner, "GET", `/v1/analytics/courses/${k.course.id}`);
    expect(res.statusCode, res.body).toBe(200);
    const a = res.json().analytics;
    expect(a.learners).toBe(2);
    expect(a.funnel.find((f: { title: string }) => f.title === "Pods quiz")).toMatchObject({
      started: 1,
      completed: 1,
    });
    expect(a.items).toEqual([expect.objectContaining({ questionId: "p1", attempts: 3, correctRate: 1 / 3 })]);
    const video = a.videos[0];
    expect(video).toMatchObject({ title: "Pods video", durationMs: 30_000, viewers: 2 });
    expect(video.buckets.map((b: { viewers: number }) => b.viewers)).toEqual([2, 1, 1, 1, 0, 0]);
    expect(a.atRisk[0]).toMatchObject({ userId: second.user.id, daysInactive: 13 });
    expect(a.atRisk[0].completionProbability).toBeLessThan(a.atRisk[1].completionProbability);
    expect(a.atRisk[0].factors).toEqual(
      expect.arrayContaining(["Inactive for 13 days", "Less than a quarter of the course done"]),
    );
  });

  it("gives admins an organisation overview with AI spend", async () => {
    const owner = await signup(ctx.app);
    const instructor = await addUser(ctx.app, owner, "trainer");
    // A call with the cost the gateway recorded; one of a model the organisation priced; one nobody priced.
    const [conn] = await ctx.services.sql<
      { id: string }[]
    >`insert into ai_connections (tenant_id, name, vendor) values (${owner.user.tenantId}, 'Own', 'mistral') returning id`;
    await ctx.services
      .sql`insert into ai_models (connection_id, tenant_id, kind, role, model, input_price, output_price) values (${conn!.id}, ${owner.user.tenantId}, 'chat', 'standard', 'own-model-x', 2, 10)`;
    await ctx.services.sql`
      insert into ai_usage (tenant_id, feature, provider, model, input_tokens, output_tokens, cache_read_tokens, cost_eur) values
        (${owner.user.tenantId}, 'mentor', 'anthropic', 'claude-opus-5-5', 1000000, 100000, 1000000, 6.2),
        (${owner.user.tenantId}, 'mentor', 'mistral', 'own-model-x', 1000000, 100000, 0, null),
        (${owner.user.tenantId}, 'mentor', 'other', 'model-nobody-priced', 1000000, 100000, 0, null)
    `;
    expect((await call(instructor, "GET", "/v1/analytics/overview")).statusCode).toBe(403);
    const overview = (await call(owner, "GET", "/v1/analytics/overview")).json().overview;
    expect(overview).toMatchObject({
      learners: 0,
      courses: 0,
      ai: { requests30d: 3, unpricedRequests30d: 1, groundedRate: null },
    });
    // 6.20 recorded + 2 + 1 by the organisation's prices; the unpriced call is not counted at another model's price.
    expect(overview.ai.estimatedCost30d).toBeCloseTo(6.2 + 2 + 1);
    expect(overview.ai.byFeature).toEqual([
      { feature: "mentor", requests: 3, estimatedCost: expect.closeTo(9.2), unpricedRequests: 1 },
    ]);
  });
});
