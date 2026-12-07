import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CourseRatings, CourseSummary, MyCourseRating, PublicCourse } from "@academy/contracts";
import {
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload && { payload }) });

describe("course ratings", () => {
  it("lets learners rate a course once they finished it, and shows the average everywhere", async () => {
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const ana = await addUser(ctx.app, owner, "student");
    const ben = await addUser(ctx.app, owner, "student");
    const { course, lo } = await draftCourse(ctx.app, trainer.token);
    await call("POST", `/v1/courses/${course.id}/publish`, trainer.token, {});
    await call("PATCH", `/v1/courses/${course.id}/settings`, owner.token, { listedPublicly: true });
    const rate = (token: string, payload: object) => call("PUT", `/v1/courses/${course.id}/rating`, token, payload);
    const finish = (token: string) => call("PUT", `/v1/learning-objects/${lo.id}/progress`, token, { completed: true });

    expect((await call("GET", `/v1/courses/${course.id}/rating`, ana.token)).json()).toEqual({
      mine: null,
      canRate: false,
      average: null,
      count: 0,
    });
    expect((await rate(ana.token, { stars: 5 })).statusCode).toBe(409);

    await finish(ana.token);
    await finish(ben.token);
    expect((await call("GET", `/v1/courses/${course.id}/rating`, ana.token)).json().canRate).toBe(true);
    expect((await rate(ana.token, { stars: 6 })).statusCode).toBe(400);
    expect((await rate(ana.token, { stars: 5, comment: "Clear and practical" })).json()).toMatchObject({
      mine: { stars: 5, comment: "Clear and practical" },
      average: 5,
      count: 1,
    });
    await rate(ben.token, { stars: 2 });
    // Changing one's mind replaces the rating.
    const changed = (await rate(ben.token, { stars: 4, comment: "Better on second look" })).json() as MyCourseRating;
    expect(changed).toMatchObject({ mine: { stars: 4 }, average: 4.5, count: 2 });

    const listed = (await call("GET", "/v1/courses", ana.token)).json().courses as CourseSummary[];
    expect(listed.find((c) => c.id === course.id)).toMatchObject({ ratingAverage: 4.5, ratingCount: 2 });
    const pub = (
      await ctx.app.inject({ method: "GET", url: `/v1/public/orgs/${owner.slug}`, headers: bearer(owner.token) })
    ).json().courses as PublicCourse[];
    expect(pub.find((c) => c.id === course.id)).toMatchObject({ ratingAverage: 4.5, ratingCount: 2 });

    // Trainers see the spread and comments, without names; learners don't.
    const ratings = (await call("GET", `/v1/courses/${course.id}/ratings`, trainer.token)).json() as CourseRatings;
    expect(ratings).toMatchObject({ average: 4.5, count: 2, distribution: [0, 0, 0, 1, 1] });
    expect(ratings.comments.map((c) => c.comment).sort()).toEqual(["Better on second look", "Clear and practical"]);
    expect(JSON.stringify(ratings)).not.toContain(ana.user.id);
    expect((await call("GET", `/v1/courses/${course.id}/ratings`, ana.token)).statusCode).toBe(403);

    // Erasing a person takes their rating out of the average.
    expect((await call("DELETE", `/v1/admin/users/${ben.user.id}`, owner.token)).statusCode).toBe(200);
    expect((await call("GET", `/v1/courses/${course.id}/rating`, ana.token)).json()).toMatchObject({
      average: 5,
      count: 1,
    });
  });
});
