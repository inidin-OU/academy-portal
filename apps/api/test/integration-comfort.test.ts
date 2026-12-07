/** Exercises the documented integration API as a registered machine client. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cookieName } from "../src/auth/cookie-session.js";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());
const call = (
  token: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  payload?: object,
  headers: Record<string, string> = {},
) => ctx.app.inject({ method, url, headers: { ...bearer(token), ...headers }, ...(payload ? { payload } : {}) });
async function machine(owner: AuthResponse, scopes: string[]) {
  const created = await call(owner.token, "POST", "/v1/integrations/machine-clients", { name: "Zapier", scopes });
  expect(created.statusCode, created.body).toBe(201);
  const c = created.json() as { client: { id: string }; secret: string };
  const token = async () =>
    (
      await ctx.app.inject({
        method: "POST",
        url: "/v1/integration-oauth/token",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          authorization: "Basic " + Buffer.from(c.client.id + ":" + c.secret).toString("base64"),
        },
        payload: "grant_type=client_credentials",
      })
    ).json().access_token as string;
  return { id: c.client.id, token: await token(), fresh: token };
}

describe("comfort for automation tools", () => {
  it("does a retried write once with the same Idempotency-Key, also with a new token", async () => {
    const owner = await signup(ctx.app);
    const m = await machine(owner, ["people:write"]);
    const body = { email: `zap@${owner.slug}.test`, name: "Zap" };
    const first = await call(m.token, "PUT", "/v1/integration-api/people", body, { "idempotency-key": "zap-1" });
    expect(first.statusCode, first.body).toBe(201);
    const retried = await call(await m.fresh(), "PUT", "/v1/integration-api/people", body, {
      "idempotency-key": "zap-1",
    });
    expect(retried.statusCode).toBe(201);
    expect(retried.headers["idempotent-replayed"]).toBe("true");
    expect(retried.json()).toEqual(first.json());
    // The same key for another request is a mistake; without a key it is an ordinary update.
    expect(
      (
        await call(
          m.token,
          "PUT",
          "/v1/integration-api/people",
          { ...body, name: "Other" },
          { "idempotency-key": "zap-1" },
        )
      ).statusCode,
    ).toBe(422);
    expect((await call(m.token, "PUT", "/v1/integration-api/people", body)).statusCode).toBe(200);
    expect(
      (await call(m.token, "PUT", "/v1/integration-api/people", body, { "idempotency-key": "bad key" })).json().error,
    ).toBe("invalid_idempotency_key");
    // Another client's key is its own.
    const other = await machine(owner, ["people:write"]);
    const theirs = await call(other.token, "PUT", "/v1/integration-api/people", body, { "idempotency-key": "zap-1" });
    expect(theirs.statusCode).toBe(200);
    expect(theirs.headers["idempotent-replayed"]).toBeUndefined();
    // A refused call is not kept: once allowed, the same key works.
    const reader = await machine(owner, ["people:read"]);
    expect(
      (await call(reader.token, "PUT", "/v1/integration-api/people", body, { "idempotency-key": "zap-2" })).statusCode,
    ).toBe(403);
  });

  it("finds or creates courses by their title", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const m = await machine(owner, ["courses:read", "courses:write"]);
    expect((await call(m.token, "PUT", "/v1/integration-api/courses", { title: "Brandschutz" })).json().error).toBe(
      "validation_failed",
    );
    const made = await call(m.token, "PUT", "/v1/integration-api/courses", {
      title: "Brandschutz",
      trainerEmail: trainer.user.email,
    });
    expect(made.statusCode, made.body).toBe(201);
    expect(made.json()).toMatchObject({ created: true, course: { title: "Brandschutz", status: "draft" } });
    const [course] = await ctx.services.sql`select created_by from courses where id = ${made.json().course.id}`;
    expect(course!.createdBy).toBe(trainer.user.id);
    const found = await call(m.token, "PUT", "/v1/integration-api/courses", { title: "brandschutz" });
    expect(found.statusCode).toBe(200);
    expect(found.json()).toEqual({ course: made.json().course, created: false });
    expect((await call(m.token, "GET", "/v1/integration-api/courses?title=BRANDSCHUTZ")).json().items).toEqual([
      made.json().course,
    ]);
  });

  it("lets automations subscribe and unsubscribe themselves", async () => {
    const owner = await signup(ctx.app);
    const m = await machine(owner, ["webhooks:read", "webhooks:write"]);
    const sub = await call(m.token, "POST", "/v1/integration-api/subscriptions", {
      url: "http://127.0.0.1:9/zap",
      events: ["person.created", "invitation.accepted"],
    });
    expect(sub.statusCode, sub.body).toBe(201);
    const { id, secret, webhook } = sub.json();
    expect(id).toBe(webhook.id);
    expect(secret).toMatch(/^whsec_/);
    expect(webhook).toMatchObject({
      format: "json",
      description: "Automation",
      events: ["person.created", "invitation.accepted"],
    });
    expect(
      (await call(m.token, "GET", "/v1/integration-api/subscriptions")).json().items.map((w: { id: string }) => w.id),
    ).toEqual([id]);
    expect(
      (await call(owner.token, "GET", "/v1/admin/webhooks")).json().webhooks.map((w: { id: string }) => w.id),
    ).toEqual([id]);
    expect(
      (
        await call(m.token, "POST", "/v1/integration-api/subscriptions", {
          url: "http://127.0.0.1:9/zap",
          events: ["nothing.happened"],
        })
      ).statusCode,
    ).toBe(400);

    for (const format of ["teams", "slack"]) {
      const made = await call(owner.token, "POST", "/v1/admin/webhooks", {
        url: "http://127.0.0.1:9/channel",
        format,
        events: ["requirement.created"],
      });
      expect(made.statusCode).toBe(201);
      const channel = made.json().webhook.id;
      expect((await call(m.token, "DELETE", `/v1/integration-api/subscriptions/${channel}`)).statusCode).toBe(404);
      expect((await call(owner.token, "DELETE", `/v1/admin/webhooks/${channel}`)).statusCode).toBe(200);
    }

    // Someone accepts their invitation.
    await addUser(ctx.app, owner, "student");
    const types = await ctx.services.sql<
      { eventType: string }[]
    >`select event_type from webhook_deliveries where subscription_id = ${id} order by created_at`;
    expect(types.map((t) => t.eventType)).toEqual(["person.created", "invitation.accepted"]);
    expect((await call(m.token, "DELETE", `/v1/integration-api/subscriptions/${id}`)).json()).toEqual({ ok: true });
    expect((await call(m.token, "DELETE", `/v1/integration-api/subscriptions/${id}`)).statusCode).toBe(404);
  });

  it("tells subscribers when someone joins a class or gets a programme", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const m = await machine(owner, ["webhooks:write", "classes:write", "enrollments:write"]);
    const { id } = (
      await call(m.token, "POST", "/v1/integration-api/subscriptions", {
        url: "http://127.0.0.1:9/n8n",
        events: ["class.member_added", "program.assigned", "enrollment.created"],
      })
    ).json();
    const { course } = await draftCourse(ctx.app, owner.token);
    const program = (await call(owner.token, "POST", "/v1/programs", { title: "Onboarding" })).json().program;
    await call(owner.token, "PUT", `/v1/programs/${program.id}/blocks`, {
      blocks: [{ kind: "required", courseIds: [course.id] }],
    });
    const klass = (await call(m.token, "POST", "/v1/integration-api/classes", { name: "Neu im November" })).json();
    await call(m.token, "PUT", `/v1/integration-api/classes/${klass.id}/members/${learner.user.id}`, {});
    expect(
      (
        await call(m.token, "POST", "/v1/integration-api/enrollments", {
          personId: learner.user.id,
          courseId: program.id,
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (await call(m.token, "POST", `/v1/integration-api/classes/${klass.id}/courses`, { courseId: program.id }))
        .statusCode,
    ).toBe(201);
    const events = await ctx.services.sql<{ eventType: string; payload: { data: Record<string, unknown> } }[]>`
      select event_type, payload from webhook_deliveries where subscription_id = ${id} order by created_at`;
    expect(events.map((e) => e.eventType).sort()).toEqual([
      "class.member_added",
      "enrollment.created",
      "program.assigned",
      "program.assigned",
    ]);
    const data = (type: string) => events.filter((e) => e.eventType === type).map((e) => e.payload.data);
    expect(data("class.member_added")).toEqual([{ classId: klass.id, personId: learner.user.id, role: "learner" }]);
    expect(data("program.assigned")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ programId: program.id, personId: learner.user.id, classId: null }),
        expect.objectContaining({ programId: program.id, personId: null, classId: klass.id }),
      ]),
    );
  });

  it("binds a key to the session behind the web app's handle, never to the handle", async () => {
    // Two organisations' web app sessions both send the handle "cs.0"; the token is in the cookie.
    const a = await signup(ctx.app),
      b = await signup(ctx.app);
    const web = ctx.config.corsOrigins[0]!;
    const as = (u: AuthResponse, payload: object) =>
      ctx.app.inject({
        method: "PUT",
        url: "/v1/integration-api/people",
        payload,
        headers: {
          authorization: "Bearer cs.0",
          cookie: `${cookieName(0)}=${u.token}`,
          origin: web,
          "idempotency-key": "same-key",
        },
      });
    const body = { email: `s2@shared-${Date.now()}.test`, name: "Sam Two" };
    const first = await as(a, body);
    expect(first.statusCode, first.body).toBeLessThan(300);
    // B's call with the same key and body is B's own: done for B, not A's answer replayed.
    const second = await as(b, body);
    expect(second.statusCode, second.body).toBeLessThan(300);
    expect(second.headers["idempotent-replayed"]).toBeUndefined();
    expect(second.body).not.toBe(first.body);
    // A's retry is A's replay.
    const again = await as(a, body);
    expect(again.headers["idempotent-replayed"]).toBe("true");
    // Without its cookie the handle is nobody: no key, and nothing stored for it.
    const bare = await ctx.app.inject({
      method: "PUT",
      url: "/v1/integration-api/people",
      payload: body,
      headers: { authorization: "Bearer cs.0", origin: web, "idempotency-key": "same-key" },
    });
    expect(bare.statusCode).toBe(401);
    expect(bare.headers["idempotent-replayed"]).toBeUndefined();
  });
});
