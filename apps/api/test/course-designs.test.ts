// Course designs (ADR 0590): a course's own choice with its copy, the organisation's default and its lock, and the
// design the course detail carries for its lessons.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (u: AuthResponse, method: "GET" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

describe("course designs", () => {
  it("follows the Academy's default, then the course's choice, then an organisation's lock", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const learner = await addUser(ctx.app, owner, "student");
    const { course } = await draftCourse(ctx.app, trainer.token);
    const url = `/v1/courses/${course.id}/design`;

    const first = (await call(trainer, "GET", url)).json().design;
    expect(first).toMatchObject({ from: "academy", choice: null, locked: false, design: { id: "academy-navy" } });
    expect(first.design.page.surface).toBe("#ffffff");
    expect((await call(learner, "GET", url)).statusCode).toBe(403);
    expect((await call(learner, "PUT", url, { design: "academy-light" })).statusCode).toBe(403);
    expect((await call(trainer, "PUT", url, { design: "nobody-made-this" })).statusCode).toBe(400);

    const chosen = (await call(trainer, "PUT", url, { design: "academy-light" })).json().design;
    expect(chosen).toMatchObject({ from: "course", choice: "academy-light", stale: false });
    expect(chosen.design.page.band).toBe(true);
    const detail = (await call(trainer, "GET", `/v1/courses/${course.id}`)).json().course;
    expect(detail.design).toMatchObject({ from: "course", design: { id: "academy-light" } });

    // The organisation's default: only administrators set it; a lock wins over the course's choice.
    const org = "/v1/organisation/course-design";
    expect((await call(trainer, "PUT", org, { design: "academy-clear", locked: true })).statusCode).toBe(403);
    expect((await call(owner, "PUT", org, { design: "academy-clear", locked: false })).json()).toEqual({
      design: "academy-clear",
      locked: false,
    });
    expect((await call(trainer, "GET", url)).json().design).toMatchObject({ from: "course", choice: "academy-light" });
    await call(owner, "PUT", org, { design: "academy-clear", locked: true });
    expect((await call(trainer, "GET", url)).json().design).toMatchObject({
      from: "organisation",
      locked: true,
      choice: "academy-light",
      design: { id: "academy-clear" },
    });

    // Following the organisation again: the course's own choice is gone, the default stays.
    await call(owner, "PUT", org, { design: "academy-clear", locked: false });
    await call(trainer, "PUT", url, { design: null });
    expect((await call(trainer, "GET", url)).json().design).toMatchObject({
      from: "organisation",
      choice: null,
      design: { id: "academy-clear" },
    });
    expect((await call(owner, "PUT", org, { design: null, locked: true })).json()).toEqual({
      design: null,
      locked: false,
    });
  });

  it("keeps the course's copy when the organisation changes its own design, and says it changed", async () => {
    const owner = await signup(ctx.app);
    const base = (await call(owner, "GET", "/v1/slide-designs")).json().designs[0];
    const made = await ctx.app.inject({
      method: "POST",
      url: "/v1/slide-designs",
      headers: bearer(owner.token),
      payload: { design: { ...base, id: "x", name: "Ours", accent: "#0d9488" } },
    });
    expect(made.statusCode).toBe(201);
    const id = made.json().id as string;
    const { course } = await draftCourse(ctx.app, owner.token);
    const url = `/v1/courses/${course.id}/design`;
    await call(owner, "PUT", url, { design: id });

    await call(owner, "PUT", `/v1/slide-designs/${id}`, { design: { ...base, id, name: "Ours", accent: "#b45309" } });
    const after = (await call(owner, "GET", url)).json().design;
    expect(after).toMatchObject({ from: "course", stale: true, design: { accent: "#0d9488" } });
    expect((await call(owner, "PUT", url, { design: id })).json().design).toMatchObject({
      stale: false,
      design: { accent: "#b45309" },
    });
  });
});
