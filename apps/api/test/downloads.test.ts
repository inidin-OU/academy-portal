import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CourseFile, MyResource } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (user: AuthResponse, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(user.token), ...(payload ? { payload } : {}) });
const upload = (user: AuthResponse, url: string, name: string, body: string) =>
  ctx.app.inject({
    method: "POST",
    url,
    headers: {
      ...bearer(user.token),
      "content-type": "application/octet-stream",
      "x-file-name": encodeURIComponent(name),
    },
    payload: body,
  });
const resources = async (user: AuthResponse) =>
  (await call(user, "GET", "/v1/me/resources")).json().resources as MyResource[];

describe("course handouts and my downloads", () => {
  it("trainers add handouts; learners of the course download them, others don't see them", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const ana = await addUser(ctx.app, owner, "student");
    const ben = await addUser(ctx.app, owner, "student");
    const { course } = await draftCourse(ctx.app, trainer.token, "Fire safety");
    await call(trainer, "POST", `/v1/courses/${course.id}/publish`);

    expect((await upload(trainer, `/v1/courses/${course.id}/files`, "run.exe", "MZ")).statusCode).toBe(415);
    expect((await upload(ana, `/v1/courses/${course.id}/files`, "Mine.pdf", "%PDF")).statusCode).toBe(403);
    const added = await upload(
      trainer,
      `/v1/courses/${course.id}/files`,
      "Checkliste Brandschutz.pdf",
      "%PDF-1.4 checklist",
    );
    expect(added.statusCode).toBe(201);
    const file = added.json().file as CourseFile;
    expect(file).toMatchObject({ name: "Checkliste Brandschutz.pdf", sizeBytes: 18 });

    const listed = (await call(ana, "GET", `/v1/courses/${course.id}/files`)).json().files as CourseFile[];
    expect(listed.map((f) => f.id)).toEqual([file.id]);
    const got = await ctx.app.inject({ method: "GET", url: listed[0]!.url, headers: bearer(ana.token) });
    expect(got.statusCode).toBe(200);
    expect(got.headers["content-type"]).toBe("application/pdf");
    expect(got.body).toBe("%PDF-1.4 checklist");
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: `/v1/course-files/${listed[0]!.url.split("/").pop()}x`,
          headers: bearer(ana.token),
        })
      ).statusCode,
    ).toBe(403);

    const mine = await resources(ana);
    expect(mine).toEqual([
      expect.objectContaining({
        id: file.id,
        source: "course",
        sourceId: course.id,
        sourceTitle: "Fire safety",
        signed: true,
        uploadedBy: trainer.user.name,
      }),
    ]);

    // Restricted to people it's assigned to: Ben no longer has it, Ana does once assigned.
    await call(trainer, "PATCH", `/v1/courses/${course.id}/settings`, { access: "restricted" });
    expect((await call(ben, "GET", `/v1/courses/${course.id}/files`)).statusCode).toBe(404);
    expect(await resources(ben)).toEqual([]);
    await call(trainer, "POST", `/v1/courses/${course.id}/assign`, { userIds: [ana.user.id] });
    expect((await resources(ana)).map((r) => r.id)).toEqual([file.id]);

    expect((await call(ana, "DELETE", `/v1/courses/${course.id}/files/${file.id}`)).statusCode).toBe(403);
    expect((await call(trainer, "DELETE", `/v1/courses/${course.id}/files/${file.id}`)).statusCode).toBe(204);
    expect(await resources(ana)).toEqual([]);
  });

  it("lists files of the live sessions I took part in, not of others", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const ana = await addUser(ctx.app, owner, "student");
    const ben = await addUser(ctx.app, owner, "student");
    const session = (
      await call(trainer, "POST", "/v1/live-sessions", {
        title: "Notruf üben",
        scheduledStart: new Date(Date.now() + 3600_000).toISOString(),
      })
    ).json().session;
    await call(trainer, "POST", `/v1/live-sessions/${session.id}/join`);
    expect((await call(trainer, "POST", `/v1/live-sessions/${session.id}/start`)).statusCode).toBe(200);
    expect((await call(ana, "POST", `/v1/live-sessions/${session.id}/join`)).statusCode).toBe(200);
    const shared = await upload(trainer, `/v1/live-sessions/${session.id}/files`, "Ablauf.pdf", "%PDF-1.4 handout");
    expect(shared.statusCode).toBe(201);

    const mine = await resources(ana);
    expect(mine).toEqual([
      expect.objectContaining({
        name: "Ablauf.pdf",
        source: "live",
        sourceId: session.id,
        sourceTitle: "Notruf üben",
        signed: true,
      }),
    ]);
    expect((await ctx.app.inject({ method: "GET", url: mine[0]!.url, headers: bearer(ana.token) })).body).toBe(
      "%PDF-1.4 handout",
    );
    expect(await resources(ben)).toEqual([]);
  });
});
