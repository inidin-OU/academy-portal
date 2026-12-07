import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { MyTraining, ProgramProgress } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const call = (method: "GET" | "POST" | "PUT" | "PATCH", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

/** A published course open only to whom it is given. */
async function course(token: string, title: string) {
  const c = await draftCourse(ctx.app, token, title);
  await call("PATCH", `/v1/courses/${c.course.id}/settings`, token, { access: "restricted" });
  expect((await call("POST", `/v1/courses/${c.course.id}/publish`, token)).statusCode).toBe(200);
  return c;
}

describe("programmes", () => {
  it("opens blocks in order, completes the round from its courses, and rejects bad blocks", async () => {
    const owner = await signup(ctx.app);
    const ana = await addUser(ctx.app, owner, "student");
    const a = await course(owner.token, "Basics");
    const b = await course(owner.token, "Option one");
    const c = await course(owner.token, "Option two");
    const created = await call("POST", "/v1/programs", owner.token, { title: "Safety officer" });
    expect(created.statusCode).toBe(201);
    const program = created.json().program;
    expect((await call("POST", `/v1/courses/${program.id}/publish`, owner.token)).json().error).toBe("empty_program");

    // A programme can't hold another programme, nor ask for more than its block has.
    const other = (await call("POST", "/v1/programs", owner.token, { title: "Other" })).json().program;
    expect(
      (
        await call("PUT", `/v1/programs/${program.id}/blocks`, owner.token, {
          blocks: [{ kind: "required", courseIds: [other.id] }],
        })
      ).json().error,
    ).toBe("program_course_invalid");
    expect(
      (
        await call("PUT", `/v1/programs/${program.id}/blocks`, owner.token, {
          blocks: [{ kind: "elective", minCount: 3, courseIds: [b.course.id, c.course.id] }],
        })
      ).statusCode,
    ).toBe(400);

    const saved = await call("PUT", `/v1/programs/${program.id}/blocks`, owner.token, {
      blocks: [
        { title: "Start", kind: "required", courseIds: [a.course.id] },
        { title: "Choose", kind: "elective", minCount: 1, locked: true, courseIds: [b.course.id, c.course.id] },
      ],
    });
    expect(
      saved
        .json()
        .program.blocks.map((x: { kind: string; locked: boolean; courses: unknown[] }) => [
          x.kind,
          x.locked,
          x.courses.length,
        ]),
    ).toEqual([
      ["required", false, 1],
      ["elective", true, 2],
    ]);
    expect((await call("POST", `/v1/courses/${program.id}/publish`, owner.token)).statusCode).toBe(200);

    const team = (await call("POST", "/v1/teams", owner.token, { name: "Safety" })).json().team;
    await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: [ana.user.id] });
    await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, {
      courseId: program.id,
      kind: "mandatory",
      dueDays: 30,
    });
    const mine = async () => ((await call("GET", "/v1/me/trainings", ana.token)).json().trainings as MyTraining[])[0]!;
    expect(await mine()).toMatchObject({ state: "open", course: { id: program.id, title: "Safety officer" } });

    // The first block is open, the locked one not yet, in the API and in course access.
    expect((await call("GET", `/v1/courses/${a.course.id}`, ana.token)).statusCode).toBe(200);
    expect((await call("GET", `/v1/courses/${b.course.id}`, ana.token)).statusCode).toBe(404);
    let progress: ProgramProgress = (await call("GET", `/v1/programs/${program.id}/progress`, ana.token)).json();
    expect(progress.blocks.map((x) => [x.done, x.open, x.needed])).toEqual([
      [false, true, 1],
      [false, false, 1],
    ]);

    await call("PUT", `/v1/learning-objects/${a.lo.id}/progress`, ana.token, { completed: true });
    expect((await call("GET", `/v1/courses/${b.course.id}`, ana.token)).statusCode).toBe(200);
    progress = (await call("GET", `/v1/programs/${program.id}/progress`, ana.token)).json();
    expect(progress.blocks.map((x) => [x.done, x.open])).toEqual([
      [true, true],
      [false, true],
    ]);
    expect((await mine()).state).toBe("open");

    // One of the electives completes the programme and its round.
    await call("PUT", `/v1/learning-objects/${c.lo.id}/progress`, ana.token, { completed: true });
    progress = (await call("GET", `/v1/programs/${program.id}/progress`, ana.token)).json();
    expect(progress.done).toBe(true);
    const done = await mine();
    expect(done.state).toBe("done");
    expect(done.history[0]).toMatchObject({ status: "completed" });

    // Outside the organisation, nothing.
    const stranger = await signup(ctx.app);
    expect((await call("GET", `/v1/programs/${program.id}`, stranger.token)).statusCode).toBe(404);
  });
});
