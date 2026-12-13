import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CourseDeck } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const call = (method: "GET" | "POST", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

/** A canvas deck without a design. */
async function deck(token: string, title: string): Promise<string> {
  const r = await call("POST", "/v1/presentations", token, {
    kind: "canvas",
    title,
    deck: { version: 1, background: "#ffffff", items: [], path: [] },
  });
  expect(r.statusCode).toBe(201);
  return r.json().presentation.id;
}

/** A lesson of the course's module showing the presentation. */
async function show(token: string, moduleId: string, presentationId: string) {
  const r = await call("POST", `/v1/modules/${moduleId}/learning-objects`, token, {
    type: "presentation",
    title: "Slides",
    durationSeconds: 300,
    skillTags: [],
    content: { presentationId },
  });
  expect(r.statusCode).toBe(201);
}

describe("a course's presentations under its design (ADR 0595)", () => {
  it("lists the course's decks with the courses that share them and puts the chosen ones under its design", async () => {
    const owner = await signup(ctx.app);
    const a = await draftCourse(ctx.app, owner.token, "Alpha");
    const b = await draftCourse(ctx.app, owner.token, "Beta");
    const shared = await deck(owner.token, "Shared");
    const own = await deck(owner.token, "Own");
    const elsewhere = await deck(owner.token, "Elsewhere");
    await show(owner.token, a.module.id, shared);
    await show(owner.token, b.module.id, shared);
    await show(owner.token, a.module.id, own);
    await show(owner.token, b.module.id, elsewhere);

    const listed: CourseDeck[] = (
      await call("GET", `/v1/courses/${a.course.id}/presentations/design`, owner.token)
    ).json().presentations;
    expect(listed.map((d) => [d.title, d.otherCourses, d.matches])).toEqual([
      ["Own", 0, false],
      ["Shared", 1, false],
    ]);

    // Only decks the course shows.
    const refused = await call("POST", `/v1/courses/${a.course.id}/presentations/design`, owner.token, {
      presentationIds: [elsewhere],
    });
    expect(refused.statusCode).toBe(400);

    const applied: CourseDeck[] = (
      await call("POST", `/v1/courses/${a.course.id}/presentations/design`, owner.token, { presentationIds: [own] })
    ).json().presentations;
    const design = (await call("GET", `/v1/courses/${a.course.id}/design`, owner.token)).json().design.design;
    expect(applied.find((d) => d.id === own)).toMatchObject({ matches: true, designId: design.id });
    expect(applied.find((d) => d.id === shared)).toMatchObject({ matches: false });
    const stored = (await call("GET", `/v1/presentations/${own}`, owner.token)).json().presentation.deck;
    expect(stored.design.id).toBe(design.id);

    // Learners neither list nor change them.
    const learner = await addUser(ctx.app, owner, "student");
    expect((await call("GET", `/v1/courses/${a.course.id}/presentations/design`, learner.token)).statusCode).toBe(403);
  });
});
