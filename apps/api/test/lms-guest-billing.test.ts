import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { activeLearners, lmsGuests } from "../src/billing/plans.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

/** People from a foreign LMS are not active learners; the organisation sees their own number (ADR 0429, point 7). */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

describe("counting people from a foreign LMS", () => {
  it("counts them apart from the active learners", async () => {
    const owner = await signup(ctx.app);
    const { course, lo } = await draftCourse(ctx.app, owner.token, "A course for an LMS");
    expect(
      (await ctx.app.inject({ method: "POST", url: `/v1/courses/${course.id}/publish`, headers: bearer(owner.token) }))
        .statusCode,
    ).toBeLessThan(300);
    const member = await addUser(ctx.app, owner, "student");
    const learner = await addUser(ctx.app, owner, "student");
    await ctx.services.sql`update users set lms_guest_until = now() + interval '1 day' where id = ${learner.user.id}`;
    const guest = ctx.app.jwt.sign({
      sub: learner.user.id,
      tid: owner.user.tenantId,
      roles: ["student"],
      name: "LMS learner",
      email: learner.user.email,
      lms: { course: course.id },
    });

    for (const token of [member.token, guest]) {
      const res = await ctx.app.inject({
        method: "PUT",
        url: `/v1/learning-objects/${lo.id}/progress`,
        headers: bearer(token),
        payload: { completed: true },
      });
      expect(res.statusCode, res.body).toBeLessThan(300);
    }
    expect(await activeLearners(ctx.services.sql, owner.user.tenantId)).toBe(1);
    expect(await lmsGuests(ctx.services.sql, owner.user.tenantId)).toBe(1);
  });
});
