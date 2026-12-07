import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AuthResponse,
  CompanionMemoryView,
  MentorConversation,
  MentorStreamEvent,
  SendMentorMessageRequest,
} from "@academy/contracts";
import { addUser, bearer, createTestApp, offerAiToLearners, signup, type TestContext } from "./helpers.js";
import { withTenant } from "../src/db/client.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (who: { token: string }, method: "GET" | "POST" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(who.token), ...(payload ? { payload } : {}) });

type Done = Extract<MentorStreamEvent, { type: "done" }>;
async function turn(user: AuthResponse, id: string, body: SendMentorMessageRequest): Promise<Done> {
  const res = await call(user, "POST", `/v1/mentor/conversations/${id}/messages`, body);
  expect(res.statusCode, res.body).toBe(200);
  const done = res.body
    .split("\n")
    .filter((l) => l.startsWith("data: "))
    .map((l) => JSON.parse(l.slice(6)) as MentorStreamEvent)
    .find((e): e is Done => e.type === "done");
  expect(done, res.body).toBeDefined();
  return done!;
}

async function fixture() {
  const owner = await signup(ctx.app);
  await offerAiToLearners(ctx.app, owner);
  const learner = await addUser(ctx.app, owner, "student");
  const colleague = await addUser(ctx.app, owner, "student");
  const plan = (await call(learner, "POST", "/v1/mentor/conversations", { scope: "plan" })).json()
    .conversation as MentorConversation;
  return { owner, learner, colleague, plan, tenantId: owner.user.tenantId };
}

describe("planning what to learn with the companion (ADR 0142)", () => {
  it("works out the wish step by step with choices, a scale and a summary to confirm", async () => {
    const f = await fixture();
    expect(f.plan.scope).toBe("plan");

    const first = await turn(f.learner, f.plan.id, { text: "I want to learn how to build a website" });
    expect(first.message.ui).toMatchObject({
      type: "choice",
      options: [
        expect.objectContaining({ id: "o1", icon: "layout" }),
        expect.objectContaining({ icon: "server" }),
        expect.objectContaining({ icon: null }),
      ],
    });
    expect(first.message.grounded).toBeNull();
    expect(first.wish).toMatchObject({
      status: "open",
      wish: { topic: "I want to learn how to build a website", area: null },
    });

    const second = await turn(f.learner, f.plan.id, {
      text: "Design and build pages (frontend)",
      answer: { choices: ["Design and build pages (frontend)"] },
    });
    expect(second.message.ui).toMatchObject({ type: "scale", low: "Not at all", high: "Very well" });
    expect(second.wish?.wish.area).toBe("Design and build pages (frontend)");

    const third = await turn(f.learner, f.plan.id, { text: "4", answer: { scale: 4 } });
    expect(third.message.ui).toMatchObject({ type: "summary" });
    expect(third.wish?.wish).toMatchObject({ level: "advanced", topic: "I want to learn how to build a website" });

    const done = await turn(f.learner, f.plan.id, { text: "Yes, that fits.", answer: { confirm: true } });
    expect(done.message.ui).toBeUndefined();
    // No course in this organisation fits: the wish waits for a course on demand (ADR 0144).
    expect(done.wish?.status).toBe("no_match");

    // The conversation shows its elements and the wish when opened again.
    const opened = (await call(f.learner, "GET", `/v1/mentor/conversations/${f.plan.id}`)).json()
      .conversation as MentorConversation;
    expect(opened.messages!.filter((m) => m.role === "assistant").map((m) => m.ui?.type ?? null)).toEqual([
      "choice",
      "scale",
      "summary",
      null,
    ]);
    expect(opened.wish).toMatchObject({ status: "no_match", wish: { level: "advanced" } });
  });

  it("confirms only a summary that was just shown", async () => {
    const f = await fixture();
    const early = await turn(f.learner, f.plan.id, { text: "Yes", answer: { confirm: true } });
    expect(early.wish?.status).toBe("open");
  });

  it("keeps the wish in the person's vault, for them alone", async () => {
    const f = await fixture();
    await turn(f.learner, f.plan.id, { text: "I want to learn how to build a website" });
    const asLearner = { tenantId: f.tenantId, userId: f.learner.user.id };
    const [raw] = await withTenant(
      ctx.services.sql,
      asLearner,
      (tx) => tx<{ brief: unknown }[]>`select brief from companion_wishes`,
    );
    expect(raw!.brief).toEqual({ $enc: expect.stringMatching(/^penc:v1:/) });
    const [ui] = await withTenant(
      ctx.services.sql,
      asLearner,
      (tx) => tx<{ ui: unknown }[]>`select ui from mentor_messages where role = 'assistant'`,
    );
    expect(ui!.ui).toEqual({ $enc: expect.stringMatching(/^penc:v1:/) });

    for (const other of [f.owner, f.colleague]) {
      expect((await call(other, "GET", `/v1/mentor/conversations/${f.plan.id}`)).statusCode).toBe(404);
      expect(((await call(other, "GET", "/v1/companion/memory")).json() as CompanionMemoryView).wishes).toEqual([]);
      expect(
        await withTenant(
          ctx.services.sql,
          { tenantId: f.tenantId, userId: other.user.id },
          (tx) => tx`select 1 from companion_wishes`,
        ),
      ).toHaveLength(0);
    }

    // On "what my companion knows about me", in the own export, and gone when deleted.
    const view = (await call(f.learner, "GET", "/v1/companion/memory")).json() as CompanionMemoryView;
    expect(view.wishes).toEqual([expect.objectContaining({ status: "open", conversationId: f.plan.id })]);
    expect((await call(f.learner, "GET", "/v1/me/export")).json().mentor.memory.wishes).toHaveLength(1);
    expect(
      JSON.stringify((await call(f.owner, "GET", `/v1/admin/users/${f.learner.user.id}/export`)).json()),
    ).not.toContain("build a website");
    expect((await call(f.colleague, "DELETE", `/v1/companion/wishes/${view.wishes[0]!.id}`)).statusCode).toBe(404);
    expect((await call(f.learner, "DELETE", `/v1/companion/wishes/${view.wishes[0]!.id}`)).statusCode).toBe(200);
    expect(((await call(f.learner, "GET", "/v1/companion/memory")).json() as CompanionMemoryView).wishes).toEqual([]);
  });

  it("plans without a course", async () => {
    const f = await fixture();
    const res = await call(f.learner, "POST", "/v1/mentor/conversations", { scope: "plan", courseId: f.plan.id });
    expect(res.statusCode).toBe(400);
  });
});
