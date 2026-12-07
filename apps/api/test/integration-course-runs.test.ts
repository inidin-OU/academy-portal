import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());
const call = (token: string, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
async function machine(owner: AuthResponse, scopes: string[]) {
  const created = await call(owner.token, "POST", "/v1/integrations/machine-clients", { name: "n8n", scopes });
  expect(created.statusCode, created.body).toBe(201);
  const c = created.json() as { client: { id: string }; secret: string };
  const issued = await ctx.app.inject({
    method: "POST",
    url: "/v1/integration-oauth/token",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: "Basic " + Buffer.from(c.client.id + ":" + c.secret).toString("base64"),
    },
    payload: "grant_type=client_credentials",
  });
  return { id: c.client.id, token: issued.json().access_token as string };
}

describe("courses on request through the integration API, from the course factory (ADR 0252)", () => {
  it("starts a team run for a trainer within the organisation's caps, never above them", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const learner = await addUser(ctx.app, owner, "student");
    const m = await machine(owner, ["course-runs:read", "course-runs:write"]);
    const brief = {
      title: "Arbeitsschutz im Lager",
      language: "de",
      size: "short",
      notes: "Gabelstapler, Regale, Erste Hilfe",
    };

    expect(
      (await call(m.token, "POST", "/v1/integration-api/course-runs", { ...brief, trainerId: learner.user.id })).json()
        .error,
    ).toBe("not_a_trainer");
    expect((await call(m.token, "POST", "/v1/integration-api/course-runs", brief)).statusCode).toBe(400);
    // The organisation's caps per course (3 € and 6 € until set) are the most an automation spends.
    const above = await call(m.token, "POST", "/v1/integration-api/course-runs", {
      ...brief,
      trainerEmail: trainer.user.email,
      costCap: 50,
    });
    expect(above.statusCode).toBe(409);
    expect(above.json().error).toBe("above_budget");

    const started = await call(m.token, "POST", "/v1/integration-api/course-runs", {
      ...brief,
      trainerEmail: trainer.user.email.toUpperCase(),
    });
    expect(started.statusCode, started.body).toBe(201);
    const run = started.json();
    // The course factory's order for teams (ADR 0252): its cap is the order's hard cap; no person owns it.
    expect(run).toMatchObject({
      title: brief.title,
      trainerId: trainer.user.id,
      status: "queued",
      costCapEur: 6,
      hardCapEur: null,
      courseId: null,
      waitReason: null,
    });
    const [row] = await ctx.services.sql<
      { kind: string; tenantId: string; ownerUserId: string | null; trainer: string }[]
    >`
      select j.kind, t.tenant_id, j.owner_user_id, j.state->'order'->>'trainer' as trainer from kit_jobs j join kit_topics t on t.id = j.topic_id where j.id = ${run.id}`;
    expect(row).toEqual({ kind: "order", tenantId: owner.user.tenantId, ownerUserId: null, trainer: trainer.user.id });
    // The trainer finds it in the course studio.
    expect(
      (await call(trainer.token, "GET", "/v1/admin/kit-orders")).json().orders.map((o: { id: string }) => o.id),
    ).toEqual([run.id]);
    expect(
      (await call(m.token, "GET", "/v1/integration-api/course-runs")).json().items.map((r: { id: string }) => r.id),
    ).toEqual([run.id]);
    const [logged] = await ctx.services.sql<
      { details: { machineClientId: string } }[]
    >`select details from audit_log where target = ${"course-run:" + run.id} and action = 'course_run.requested'`;
    expect(logged!.details.machineClientId).toBe(m.id);

    // No way to more budget through the API.
    expect(
      (await call(m.token, "POST", `/v1/integration-api/course-runs/${run.id}/budget`, { hardCap: 50 })).statusCode,
    ).toBe(404);
    const cancelled = await call(m.token, "POST", `/v1/integration-api/course-runs/${run.id}/cancel`);
    expect(cancelled.statusCode, cancelled.body).toBe(200);
    expect(cancelled.json().status).toBe("cancelled");
    expect((await call(m.token, "POST", `/v1/integration-api/course-runs/${run.id}/cancel`)).json().error).toBe(
      "run_finished",
    );

    // Another organisation's machine doesn't see it; a reader can't start one.
    const other = await signup(ctx.app);
    expect(
      (
        await call(
          (await machine(other, ["course-runs:read"])).token,
          "GET",
          `/v1/integration-api/course-runs/${run.id}`,
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await call((await machine(owner, ["course-runs:read"])).token, "POST", "/v1/integration-api/course-runs", {
          ...brief,
          trainerId: trainer.user.id,
        })
      ).statusCode,
    ).toBe(403);
  });

  it("publishes the finished course and tells subscribers how the run goes", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const m = await machine(owner, ["course-runs:read", "course-runs:write"]);
    const hook = await call(owner.token, "POST", "/v1/admin/webhooks", {
      url: "http://127.0.0.1:9/hook",
      events: ["course_run.started", "course_run.completed", "course_run.failed"],
    });
    expect(hook.statusCode, hook.body).toBe(201);
    const run = (
      await call(m.token, "POST", "/v1/integration-api/course-runs", {
        title: "Datenschutz für neue Kolleg:innen",
        trainerId: trainer.user.id,
      })
    ).json();
    expect((await call(m.token, "POST", `/v1/integration-api/course-runs/${run.id}/publish`)).json().error).toBe(
      "run_not_done",
    );

    const { course } = await draftCourse(ctx.app, trainer.token, "Datenschutz");
    // The order runs (once started, however often it looks at its jobs), then makes its course.
    await ctx.services
      .sql`update kit_jobs set status = 'running', state = jsonb_set(state, '{order,started}', 'true') where id = ${run.id}`;
    await ctx.services.sql`update kit_jobs set status = 'queued' where id = ${run.id}`;
    await ctx.services.sql`update kit_jobs set status = 'running' where id = ${run.id}`;
    await ctx.services
      .sql`update kit_jobs set status = 'done', finished_at = now(), course_id = ${course.id} where id = ${run.id}`;
    const events = await ctx.services.sql<{ eventType: string; payload: { data: Record<string, unknown> } }[]>`
      select event_type, payload from webhook_deliveries where subscription_id = ${hook.json().webhook.id} order by created_at`;
    expect(events.map((e) => e.eventType)).toEqual(["course_run.started", "course_run.completed"]);
    expect(events[0]!.payload.data).toMatchObject({ runId: run.id, title: "Datenschutz für neue Kolleg:innen" });
    expect(events[1]!.payload.data).toMatchObject({ runId: run.id, courseId: course.id, status: "done" });

    const published = await call(m.token, "POST", `/v1/integration-api/course-runs/${run.id}/publish`);
    expect(published.statusCode, published.body).toBe(200);
    expect(published.json()).toMatchObject({ courseId: course.id, courseStatus: "published" });
    // A person's own order is theirs: no event for the organisation.
    await ctx.services
      .sql`update kit_jobs set state = state #- '{order,trainer}', status = 'failed' where id = ${run.id}`;
    const [failed] = await ctx.services
      .sql`select 1 from webhook_deliveries where subscription_id = ${hook.json().webhook.id} and event_type = 'course_run.failed'`;
    expect(failed).toBeUndefined();
  });
});
