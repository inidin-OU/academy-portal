import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type AuthResponse, type CoursePackagePage } from "@academy/contracts";
import {
  addUser,
  authHeaders,
  bearer,
  createTestApp,
  pairLearningApp,
  draftCourse,
  signup,
  type TestContext,
} from "./helpers.js";

/** The offline course package for the learning app (ADR 0345). */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

async function course(owner: AuthResponse, longReadings = 0) {
  const { course, module } = await draftCourse(ctx.app, owner.token, "Offline course");
  const add = async (payload: object) => {
    const res = await ctx.app.inject({
      method: "POST",
      url: `/v1/modules/${module.id}/learning-objects`,
      headers: bearer(owner.token),
      payload,
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json().learningObject as { id: string };
  };
  const reading = await add({
    type: "reading",
    title: "Read me",
    content: { body: "Services route traffic to pods." },
  });
  const quiz = await add({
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
  });
  const external = await add({ type: "external", title: "A package", content: {} });
  for (let i = 0; i < longReadings; i++)
    await add({ type: "reading", title: `Long ${i}`, content: { body: `${i} `.repeat(20_000) } });
  const file = await ctx.app.inject({
    method: "POST",
    url: `/v1/courses/${course.id}/files`,
    headers: { ...bearer(owner.token), "content-type": "application/octet-stream", "x-file-name": "handout.pdf" },
    payload: Buffer.from("%PDF-1.4\n%offline handout\n"),
  });
  expect([200, 201]).toContain(file.statusCode);
  expect(
    (await ctx.app.inject({ method: "POST", url: `/v1/courses/${course.id}/publish`, headers: bearer(owner.token) }))
      .statusCode,
  ).toBe(200);
  return { course, reading, quiz, external };
}

const page = async (token: string, courseId: string, query = "") =>
  ctx.app.inject({
    method: "GET",
    url: `/v1/courses/${courseId}/package${query}`,
    headers: await authHeaders(token, "GET", `/v1/courses/${courseId}/package`),
  });

describe("the offline course package", () => {
  it("gives a learner the outline, progress, lessons without answers and signed downloads", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const { course: c, reading, quiz, external } = await course(owner);

    const res = await page(student.token, c.id);
    expect(res.statusCode, res.body).toBe(200);
    const first = res.json() as CoursePackagePage;
    expect(first.nextCursor).toBeNull();
    expect(first.etag).toMatch(/^[0-9a-f]{32}$/);
    expect(first.progress).toBeTruthy();
    // The outline carries no content.
    const outline = first.course as {
      modules: { learningObjects: { id: string; content?: unknown; offline: boolean }[] }[];
    };
    expect(outline.modules[0]!.learningObjects.every((lo) => lo.content === undefined)).toBe(true);
    expect(outline.modules[0]!.learningObjects.find((lo) => lo.id === external.id)!.offline).toBe(false);

    const byId = new Map(first.lessons.map((l) => [l.learningObject.id, l]));
    expect(byId.get(reading.id)!.learningObject.content).toMatchObject({ body: "Services route traffic to pods." });
    expect(JSON.stringify(byId.get(quiz.id)!.learningObject.content)).not.toContain("correctOptionIds");
    expect(byId.get(external.id)!.onlineOnly).toBeTruthy();

    // The handout, with a signed address; like every download, only with a session (ADR 0337).
    const handout = first.downloads.find((d) => d.kind === "course_file" && d.name === "handout.pdf")!;
    expect(handout.url.startsWith(ctx.config.cell.apiUrl)).toBe(true);
    const path = handout.url.slice(ctx.config.cell.apiUrl.replace(/\/+$/, "").length);
    expect((await ctx.app.inject({ method: "GET", url: path })).statusCode).toBe(401);
    const got = await ctx.app.inject({ method: "GET", url: path, headers: bearer(student.token) });
    expect(got.statusCode).toBe(200);

    // Unchanged since the etag: nothing else is sent.
    const again = (await page(student.token, c.id, `?since=${first.etag}`)).json() as CoursePackagePage;
    expect(again).toMatchObject({ unchanged: true, lessons: [], nextCursor: null });
  });

  it("comes in pages small enough for an assistant's tool result", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const { course: c } = await course(owner, 6);
    const ids: string[] = [];
    let cursor: number | null = 0;
    let pages = 0;
    while (cursor !== null) {
      const res = await page(student.token, c.id, `?cursor=${cursor}`);
      expect(res.body.length).toBeLessThan(200_000);
      const p = res.json() as CoursePackagePage;
      ids.push(...p.lessons.map((l) => l.learningObject.id));
      cursor = p.nextCursor;
      pages++;
    }
    expect(pages).toBeGreaterThan(1);
    // Every lesson once: the video of the fixture, three lessons, six long readings.
    expect(new Set(ids).size).toBe(10);
    expect(ids.length).toBe(10);
  });

  it("is as closed as the course itself", async () => {
    const owner = await signup(ctx.app);
    const { course: c } = await course(owner);
    const otherOrg = await signup(ctx.app);
    const stranger = await addUser(ctx.app, otherOrg, "student");
    expect((await page(stranger.token, c.id)).statusCode).toBe(404);
    expect((await page(owner.token, c.id, "?cursor=99")).statusCode).toBe(400);
  });

  it("works for the learning app and through MCP, with reading allowed", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const { course: c } = await course(owner);
    const tokens = await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, student, "learn:read");

    const rest = await page(tokens.access_token, c.id);
    expect(rest.statusCode, rest.body).toBe(200);
    expect((rest.json() as CoursePackagePage).lessons.length).toBe(4);

    const viaMcp = await ctx.app.inject({
      method: "POST",
      url: "/v1/mcp",
      headers: await authHeaders(tokens.access_token, "POST", "/v1/mcp"),
      payload: {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "get_course_package", arguments: { courseId: c.id } },
      },
    });
    const result = viaMcp.json().result;
    expect(result.isError).toBeUndefined();
    expect((result.structuredContent as CoursePackagePage).lessons.length).toBe(4);
  });
});
