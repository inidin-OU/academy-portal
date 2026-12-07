import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

describe("catalog", () => {
  it("builds a course with ordered modules and learning objects", async () => {
    const owner = await signup(ctx.app);
    const instructor = await addUser(ctx.app, owner, "trainer");
    const { course, module } = await draftCourse(ctx.app, instructor.token);
    expect(course).toMatchObject({ status: "draft", slug: "kubernetes-networking" });

    await ctx.app.inject({
      method: "POST",
      url: `/v1/modules/${module.id}/learning-objects`,
      headers: bearer(instructor.token),
      payload: {
        type: "quiz",
        title: "Check yourself",
        content: {
          questions: [
            {
              id: "q1",
              prompt: "Is Ingress L7?",
              options: [
                { id: "y", text: "Yes" },
                { id: "n", text: "No" },
              ],
              correctOptionIds: ["y"],
            },
          ],
        },
      },
    });
    await ctx.app.inject({
      method: "POST",
      url: `/v1/courses/${course.id}/modules`,
      headers: bearer(instructor.token),
      payload: { title: "Ingress" },
    });

    const detail = (
      await ctx.app.inject({ method: "GET", url: `/v1/courses/${course.id}`, headers: bearer(instructor.token) })
    ).json().course;
    expect(detail.modules.map((m: { title: string }) => m.title)).toEqual(["Services", "Ingress"]);
    expect(
      detail.modules[0].learningObjects.map((lo: { position: number; type: string }) => [lo.position, lo.type]),
    ).toEqual([
      [1, "video"],
      [2, "quiz"],
    ]);
    expect(detail.modules[0].learningObjects[0].skillTags).toEqual(["k8s.services"]);
  });

  it("gives duplicate titles distinct slugs", async () => {
    const owner = await signup(ctx.app);
    const a = await draftCourse(ctx.app, owner.token, "Same Title");
    const b = await draftCourse(ctx.app, owner.token, "Same Title");
    expect(a.course.slug).toBe("same-title");
    expect(b.course.slug).toMatch(/^same-title-[0-9a-f]{6}$/);
  });

  it("hides drafts from learners until published", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const { course } = await draftCourse(ctx.app, owner.token);

    const list = await ctx.app.inject({ method: "GET", url: "/v1/courses", headers: bearer(learner.token) });
    expect(list.json().courses).toEqual([]);
    expect(
      (await ctx.app.inject({ method: "GET", url: `/v1/courses/${course.id}`, headers: bearer(learner.token) }))
        .statusCode,
    ).toBe(404);

    const pub = await ctx.app.inject({
      method: "POST",
      url: `/v1/courses/${course.id}/publish`,
      headers: bearer(owner.token),
    });
    expect(pub.statusCode).toBe(200);
    expect(pub.json().course.status).toBe("published");

    const after = await ctx.app.inject({ method: "GET", url: "/v1/courses", headers: bearer(learner.token) });
    expect(after.json().courses.map((c: { id: string }) => c.id)).toEqual([course.id]);
  });

  it("forbids learners from authoring", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const res = await ctx.app.inject({
      method: "POST",
      url: "/v1/courses",
      headers: bearer(learner.token),
      payload: { title: "Mine" },
    });
    expect(res.statusCode).toBe(403);
  });

  it("refuses to publish an empty course", async () => {
    const owner = await signup(ctx.app);
    const course = (
      await ctx.app.inject({
        method: "POST",
        url: "/v1/courses",
        headers: bearer(owner.token),
        payload: { title: "Empty" },
      })
    ).json().course;
    const res = await ctx.app.inject({
      method: "POST",
      url: `/v1/courses/${course.id}/publish`,
      headers: bearer(owner.token),
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("empty_course");
  });

  it("writes publish events to the outbox exactly once", async () => {
    const owner = await signup(ctx.app);
    const { course, lo } = await draftCourse(ctx.app, owner.token);
    for (let i = 0; i < 2; i++) {
      await ctx.app.inject({ method: "POST", url: `/v1/courses/${course.id}/publish`, headers: bearer(owner.token) });
    }
    const rows = await ctx.services.sql<{ type: string; payload: { data: Record<string, unknown> } }[]>`
      select type, payload from outbox where tenant_id = ${owner.user.tenantId} order by seq
    `;
    const types = rows.map((r) => r.type);
    expect(types.filter((t) => t === "course.published")).toHaveLength(1);
    expect(types.filter((t) => t === "lo.published")).toHaveLength(1);
    const loEvent = rows.find((r) => r.type === "lo.published")!;
    expect(loEvent.payload.data).toMatchObject({
      learningObjectId: lo.id,
      courseId: course.id,
      skillTags: ["k8s.services"],
    });
  });

  it("renames and deletes modules and learning objects, closing gaps in the numbering", async () => {
    const owner = await signup(ctx.app);
    const instructor = await addUser(ctx.app, owner, "trainer");
    const { course, module, lo } = await draftCourse(ctx.app, instructor.token);
    const auth = bearer(instructor.token);
    const addReading = async (moduleId: string, title: string) =>
      (
        await ctx.app.inject({
          method: "POST",
          url: `/v1/modules/${moduleId}/learning-objects`,
          headers: auth,
          payload: { type: "reading", title, content: { body: title } },
        })
      ).json().learningObject;
    const second = await addReading(module.id, "Second");
    await addReading(module.id, "Third");
    const ingress = (
      await ctx.app.inject({
        method: "POST",
        url: `/v1/courses/${course.id}/modules`,
        headers: auth,
        payload: { title: "Ingress" },
      })
    ).json().module;
    await addReading(ingress.id, "Ingress basics");
    const tls = (
      await ctx.app.inject({
        method: "POST",
        url: `/v1/courses/${course.id}/modules`,
        headers: auth,
        payload: { title: "TLS" },
      })
    ).json().module;

    const renamed = await ctx.app.inject({
      method: "PATCH",
      url: `/v1/modules/${tls.id}`,
      headers: auth,
      payload: { title: "TLS termination" },
    });
    expect(renamed.json().module).toMatchObject({ id: tls.id, title: "TLS termination", position: 3 });

    expect(
      (await ctx.app.inject({ method: "DELETE", url: `/v1/learning-objects/${second.id}`, headers: auth })).statusCode,
    ).toBe(204);
    expect(
      (await ctx.app.inject({ method: "DELETE", url: `/v1/modules/${ingress.id}`, headers: auth })).statusCode,
    ).toBe(204);
    expect(
      (await ctx.app.inject({ method: "DELETE", url: `/v1/learning-objects/${second.id}`, headers: auth })).statusCode,
    ).toBe(404);

    const detail = (await ctx.app.inject({ method: "GET", url: `/v1/courses/${course.id}`, headers: auth })).json()
      .course;
    expect(detail.modules.map((m: { title: string; position: number }) => [m.position, m.title])).toEqual([
      [1, "Services"],
      [2, "TLS termination"],
    ]);
    expect(
      detail.modules[0].learningObjects.map((x: { id: string; position: number; title: string }) => [
        x.position,
        x.title,
      ]),
    ).toEqual([
      [1, lo.title],
      [2, "Third"],
    ]);

    // Adding after a delete continues the numbering without a gap.
    await addReading(module.id, "Fourth");
    const after = (await ctx.app.inject({ method: "GET", url: `/v1/courses/${course.id}`, headers: auth })).json()
      .course;
    expect(after.modules[0].learningObjects.map((x: { position: number }) => x.position)).toEqual([1, 2, 3]);
  });

  it("does not let authors add legacy live recording items", async () => {
    const owner = await signup(ctx.app);
    const { module } = await draftCourse(ctx.app, owner.token);
    const res = await ctx.app.inject({
      method: "POST",
      url: `/v1/modules/${module.id}/learning-objects`,
      headers: bearer(owner.token),
      payload: { type: "live_recording", title: "Recording" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("forbids learners from deleting content", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const { module, lo } = await draftCourse(ctx.app, owner.token);
    expect(
      (await ctx.app.inject({ method: "DELETE", url: `/v1/learning-objects/${lo.id}`, headers: bearer(learner.token) }))
        .statusCode,
    ).toBe(403);
    expect(
      (await ctx.app.inject({ method: "DELETE", url: `/v1/modules/${module.id}`, headers: bearer(learner.token) }))
        .statusCode,
    ).toBe(403);
  });

  it("returns 404 for unknown ids and 400 for malformed ones", async () => {
    const owner = await signup(ctx.app);
    const missing = await ctx.app.inject({
      method: "GET",
      url: "/v1/courses/00000000-0000-4000-8000-000000000000",
      headers: bearer(owner.token),
    });
    expect(missing.statusCode).toBe(404);
    const malformed = await ctx.app.inject({
      method: "GET",
      url: "/v1/courses/not-a-uuid",
      headers: bearer(owner.token),
    });
    expect(malformed.statusCode).toBe(400);
  });
});
