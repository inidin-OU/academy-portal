import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { orderSizes, type AuthResponse } from "@academy/contracts";
import {
  addUser,
  bearer,
  catalogLearner,
  createTestApp,
  draftCourse,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";
import { loadConfig } from "../src/config.js";

let ctx: TestContext;
beforeAll(async () => {
  // The age policy (ADR 0216) is on here, as in production.
  ctx = await createTestApp({ ai: { ...loadConfig().ai, agePolicy: true } });
});
afterAll(async () => {
  await ctx.close();
});

const call = (method: "GET" | "POST" | "PUT" | "PATCH", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

async function listedCourse(owner: AuthResponse, title: string, settings: object = {}) {
  const { course, lo } = await draftCourse(ctx.app, owner.token, title);
  await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
  expect(
    (await call("PATCH", `/v1/courses/${course.id}/settings`, owner.token, { listedPublicly: true, ...settings }))
      .statusCode,
  ).toBe(200);
  return { course, lo };
}

describe("free learners say they are 18 or older before a course (ADR 0304)", () => {
  it("refuses enrolling, buying, ordering and course work until then, on the server", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const { course, lo } = await listedCourse(owner, "Free course", { access: "restricted" });
    const { course: paid } = await listedCourse(owner, "Paid course", { priceCents: 4900, currency: "eur" });
    const learner = await catalogLearner(ctx, owner.slug);
    const refused = "adult_confirmation_required";

    expect((await call("GET", "/v1/me/age", learner.token)).json().needs).toEqual(["age"]);
    const enrol = await call("POST", `/v1/courses/${course.id}/enroll`, learner.token);
    expect(enrol.statusCode).toBe(403);
    expect(enrol.json().error).toBe(refused);
    expect((await call("POST", `/v1/courses/${paid.id}/checkout`, learner.token, {})).json().error).toBe(refused);
    expect(
      (
        await call("POST", `/v1/courses/${paid.id}/invoice`, learner.token, {
          billing: { name: "Lea", line1: "Street 1", postalCode: "10115", city: "Berlin", country: "DE" },
        })
      ).json().error,
    ).toBe(refused);
    expect(
      (await call("POST", "/v1/companion/orders", learner.token, { wishId: randomUUID(), size: orderSizes[0] })).json()
        .error,
    ).toBe(refused);
    expect((await ctx.services.sql`select 1 from course_enrollments where user_id = ${learner.user.id}`).length).toBe(
      0,
    );

    // A course the organisation gave them: working on it waits for the statement too.
    await ctx.services
      .sql`insert into course_enrollments (tenant_id, course_id, user_id, source) values (${owner.user.tenantId}, ${course.id}, ${learner.user.id}, 'assigned')`;
    expect(
      (await call("PUT", `/v1/learning-objects/${lo.id}/progress`, learner.token, { positionMs: 1000 })).json().error,
    ).toBe(refused);
    expect(
      (await call("PUT", `/v1/learning-objects/${lo.id}/progress`, learner.token, { completed: true })).json().error,
    ).toBe(refused);

    // Only "18 and over" is open to free learners.
    expect((await call("PUT", "/v1/me/age", learner.token, { ageGroup: "16_17" })).json().error).toBe("adults_only");
    expect((await call("PUT", "/v1/me/age", learner.token, { ageGroup: "18_plus" })).statusCode).toBe(200);
    expect(
      (await call("PUT", `/v1/learning-objects/${lo.id}/progress`, learner.token, { positionMs: 1000 })).statusCode,
    ).toBe(200);
    await ctx.services.sql`delete from course_enrollments where user_id = ${learner.user.id}`;
    expect((await call("POST", `/v1/courses/${course.id}/enroll`, learner.token)).statusCode).toBe(200);
    // Buying gets past the age now (whatever the payment set-up says next).
    expect((await call("POST", `/v1/courses/${paid.id}/checkout`, learner.token, {})).json().error).not.toBe(refused);
  }, 60_000);

  it("keeps the organisation's rules for its own people", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const { course, lo } = await listedCourse(owner, "Internal course", { access: "restricted" });
    // A member without age group or status: courses work as before, only the AI waits (ADR 0216).
    const member = await addUser(ctx.app, owner, "student");
    expect((await call("GET", "/v1/me/age", member.token)).json().needs.length).toBeGreaterThan(0);
    expect((await call("POST", `/v1/courses/${course.id}/enroll`, member.token)).statusCode).toBe(200);
    expect(
      (await call("PUT", `/v1/learning-objects/${lo.id}/progress`, member.token, { positionMs: 500 })).statusCode,
    ).toBe(200);
  }, 30_000);
});
