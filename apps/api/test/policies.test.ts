import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PolicyAcknowledgementView, PolicyOverview } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});
const call = (method: "GET" | "POST" | "PUT" | "PATCH", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

describe("policies and acknowledgements", () => {
  it("confirms a policy, completes the round, and asks again after a new version with retraining", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    const course = (
      await call("POST", "/v1/courses", owner.token, { title: "Code of conduct", summary: "How we work" })
    ).json().course;
    const module = (await call("POST", `/v1/courses/${course.id}/modules`, owner.token, { title: "Policy" })).json()
      .module;
    expect(
      (
        await call("POST", `/v1/modules/${module.id}/learning-objects`, owner.token, {
          type: "policy",
          title: "Conduct",
          durationSeconds: 300,
          skillTags: [],
          content: { text: "Be kind." },
        })
      ).statusCode,
    ).toBe(400);
    const created = await call("POST", `/v1/modules/${module.id}/learning-objects`, owner.token, {
      type: "policy",
      title: "Conduct",
      durationSeconds: 300,
      skillTags: [],
      content: { text: "Be kind.", statement: "I have read the code and follow it." },
    });
    expect(created.statusCode, created.body).toBe(201);
    const item = created.json().learningObject;
    // A draft cannot be confirmed by learners.
    expect(
      (await call("POST", `/v1/learning-objects/${item.id}/acknowledge`, learner.token, { confirmed: true }))
        .statusCode,
    ).toBe(404);
    await call("POST", `/v1/courses/${course.id}/publish`, owner.token);

    const team = (await call("POST", "/v1/teams", owner.token, { name: "Everyone" })).json().team;
    await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: [learner.user.id] });
    await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, { courseId: course.id, kind: "mandatory" });
    const overview = async () =>
      ((await call("GET", `/v1/courses/${course.id}/policies`, owner.token)).json().policies as PolicyOverview[])[0]!;
    expect((await overview()).pending.map((p) => p.id)).toEqual([learner.user.id]);

    // Marking it done by hand is refused; confirming completes the item and the round.
    expect(
      (await call("PUT", `/v1/learning-objects/${item.id}/progress`, learner.token, { completed: true })).json().error,
    ).toBe("policy_completion");
    expect((await call("POST", `/v1/learning-objects/${item.id}/acknowledge`, learner.token, {})).statusCode).toBe(400);
    const first = await call("POST", `/v1/learning-objects/${item.id}/acknowledge`, learner.token, { confirmed: true });
    expect(first.statusCode, first.body).toBe(201);
    expect(first.json().acknowledgement).toMatchObject({
      version: 1,
      statement: "I have read the code and follow it.",
      current: true,
    });
    const [round] = await ctx.services.sql<
      { status: string }[]
    >`select status from training_records where user_id = ${learner.user.id}`;
    expect(round?.status).toBe("completed");
    expect((await overview()).pending).toEqual([]);

    // A new version with retraining: the earlier confirmation no longer counts as current.
    await call("PATCH", `/v1/learning-objects/${item.id}`, owner.token, {
      content: { text: "Be kind. Report concerns.", statement: "I have read the code and follow it." },
    });
    expect(
      (
        await call("POST", `/v1/courses/${course.id}/publish`, owner.token, { changeNote: "Reporting", retrain: true })
      ).json(),
    ).toMatchObject({ version: 2, retrained: 1 });
    const after = await overview();
    expect(after).toMatchObject({ currentVersion: 2, pending: [{ id: learner.user.id }] });
    expect(after.acknowledgements[0]).toMatchObject({ version: 1, current: false, person: { id: learner.user.id } });
    await call("POST", `/v1/learning-objects/${item.id}/acknowledge`, learner.token, { confirmed: true });
    const mine = (await call("GET", `/v1/learning-objects/${item.id}/acknowledgements`, learner.token)).json()
      .acknowledgements as PolicyAcknowledgementView[];
    expect(mine.map((a) => [a.version, a.current])).toEqual([
      [2, true],
      [1, false],
    ]);
    expect(mine[0]!.person).toBeNull();

    // Only the course's makers and administrators see who confirmed.
    expect((await call("GET", `/v1/courses/${course.id}/policies`, learner.token)).statusCode).toBe(403);
    const trainer = await addUser(ctx.app, owner, "trainer");
    expect((await call("GET", `/v1/courses/${course.id}/policies`, trainer.token)).statusCode).toBe(404);
  });
});
