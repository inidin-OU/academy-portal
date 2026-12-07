import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LearningWish } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { indexPublicCourses, nearCourses } from "../src/companion/catalog.js";
import type { CommonsStore } from "../src/commons/store.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

/** Embeddings that put text about web pages on one axis and everything else on another. */
const vec = (t: string) => (/web|html|css|page|frontend/i.test(t) ? [1, 0] : [0, 1]);
const store = {
  embedder: async () => ({}),
  embed: async (texts: string[]) => ({ vectors: texts.map(vec), costEur: 0 }),
} as unknown as CommonsStore;

async function listed(token: string, title: string, list = true) {
  const { course } = await draftCourse(ctx.app, token, title);
  await ctx.app.inject({
    method: "POST",
    url: `/v1/courses/${course.id}/publish`,
    headers: bearer(token),
    payload: {},
  });
  if (list)
    await ctx.services
      .sql`update courses set listed_publicly = true, summary = ${`About ${title}`} where id = ${course.id}`;
  return course.id as string;
}

describe("the open catalog searched by meaning (ADR 0149)", () => {
  it("finds publicly listed courses close to a wish, never courses that aren't listed", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const pages = await listed(trainer.token, "Designing pages people like");
    const k8s = await listed(trainer.token, "Kubernetes Networking");
    const internal = await listed(trainer.token, "Internal frontend standards", false);
    expect(await indexPublicCourses(ctx.services.sql, store)).toBeGreaterThanOrEqual(2);
    expect(await ctx.services.sql`select 1 from public_course_vectors where course_id = ${internal}`).toHaveLength(0);
    // Unchanged courses aren't embedded again.
    const again = await indexPublicCourses(ctx.services.sql, store);
    expect(
      await ctx.services.sql`select 1 from public_course_vectors where course_id in (${pages}, ${k8s})`,
    ).toHaveLength(2);
    expect(again).toBe(0);

    const wish = LearningWish.parse({ topic: "Build a website", area: "frontend", technologies: ["HTML"] });
    const near = await nearCourses(ctx.services.sql, store, owner.user.tenantId, wish, false);
    expect(near.map((n) => n.id)).toEqual([pages]);

    // A course no longer listed loses its vector.
    await ctx.services.sql`update courses set listed_publicly = false where id = ${pages}`;
    await indexPublicCourses(ctx.services.sql, store);
    expect(await nearCourses(ctx.services.sql, store, owner.user.tenantId, wish, false)).toEqual([]);
  });

  it("reaches other organisations' public courses only when asked to", async () => {
    const a = await signup(ctx.app);
    const b = await signup(ctx.app);
    const trainerB = await addUser(ctx.app, b, "trainer");
    const theirs = await listed(trainerB.token, "HTML for beginners");
    await indexPublicCourses(ctx.services.sql, store);
    const wish = LearningWish.parse({ topic: "web pages" });
    expect((await nearCourses(ctx.services.sql, store, a.user.tenantId, wish, false)).map((n) => n.id)).not.toContain(
      theirs,
    );
    expect((await nearCourses(ctx.services.sql, store, a.user.tenantId, wish, true)).map((n) => n.id)).toContain(
      theirs,
    );
  });
});
