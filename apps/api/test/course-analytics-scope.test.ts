import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * Course analytics with its names and at-risk list only for the course's own trainers (DPIA):
 * those who made the course or teach a class it is assigned to; administrators see all.
 */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (u: AuthResponse, method: "GET" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const sql = () => ctx.services.sql;

describe("course analytics", () => {
  it("is for the trainers of the course and administrators only", async () => {
    const owner = await signup(ctx.app);
    const maker = await addUser(ctx.app, owner, "trainer");
    const stranger = await addUser(ctx.app, owner, "trainer");
    const classTeacher = await addUser(ctx.app, owner, "trainer");
    const course = (await call(maker, "POST", "/v1/courses", { title: "Brandschutz", summary: "Basics" })).json()
      .course as { id: string };
    const analytics = (u: AuthResponse) => call(u, "GET", `/v1/analytics/courses/${course.id}`);

    expect((await analytics(maker)).statusCode).toBe(200);
    expect((await analytics(owner)).statusCode).toBe(200);
    // Another trainer of the organisation who doesn't teach it: as if it weren't there.
    expect((await analytics(stranger)).statusCode).toBe(404);

    // Teaching a class the course is assigned to opens it.
    const tenantId = owner.user.tenantId;
    const [cls] = await sql()<
      { id: string }[]
    >`insert into classes (tenant_id, name) values (${tenantId}, 'Klasse A') returning id`;
    await sql()`insert into class_members (tenant_id, class_id, user_id, role) values (${tenantId}, ${cls!.id}, ${classTeacher.user.id}, 'teacher')`;
    expect((await analytics(classTeacher)).statusCode).toBe(404);
    await sql()`insert into course_class_assignments (tenant_id, course_id, class_id) values (${tenantId}, ${course.id}, ${cls!.id})`;
    expect((await analytics(classTeacher)).statusCode).toBe(200);
  });
});
