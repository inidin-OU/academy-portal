import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AuthResponse,
  CompanionMemoryView,
  MentorConversation,
  MentorStreamEvent,
  Placement,
  PlacementResult,
  SendMentorMessageRequest,
} from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, offerAiToLearners, signup, type TestContext } from "./helpers.js";
import { withTenant } from "../src/db/client.js";
import { loadConfig } from "../src/config.js";

/** A page of the source register on building websites; read when the placement asks (ADR 0233). */
function site(): Server {
  return createServer((req, res) => {
    if (req.url === "/robots.txt") return (res.writeHead(404), res.end());
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<html lang="en"><head><title>Frontend: building a website</title></head><body><main>
      <h2>HTML</h2><p>HTML describes the structure of a website page with elements such as headings and paragraphs.</p>
      <h2>CSS</h2><p>CSS sets how the elements of a website page look: colours, spacing and layout of the frontend.</p>
      <h2>Frontend</h2><p>Frontend development builds what people see and click in the browser on a website.</p>
    </main></body></html>`);
  });
}

let ctx: TestContext;
let web: Server;
beforeAll(async () => {
  web = site();
  await new Promise<void>((r) => web.listen(0, "127.0.0.1", r));
  const base = loadConfig();
  ctx = await createTestApp({
    commons: { ...base.commons, fetch: { ...base.commons.fetch, allowPrivate: true }, workers: 0 },
  });
}, 60_000);
afterAll(async () => {
  await ctx.close();
  web.close();
});

const call = (who: { token: string }, method: "GET" | "POST" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(who.token), ...(payload ? { payload } : {}) });

type Done = Extract<MentorStreamEvent, { type: "done" }>;
async function turn(user: AuthResponse, id: string, body: SendMentorMessageRequest): Promise<Done> {
  const res = await call(user, "POST", `/v1/mentor/conversations/${id}/messages`, body);
  expect(res.statusCode, res.body).toBe(200);
  return res.body
    .split("\n")
    .filter((l) => l.startsWith("data: "))
    .map((l) => JSON.parse(l.slice(6)) as MentorStreamEvent)
    .find((e): e is Done => e.type === "done")!;
}

/** Through the planning workshop to a confirmed wish about building websites. */
async function confirmedWish(user: AuthResponse) {
  const id = (
    (await call(user, "POST", "/v1/mentor/conversations", { scope: "plan" })).json().conversation as MentorConversation
  ).id;
  await turn(user, id, { text: "I want to learn how to build a website" });
  await turn(user, id, {
    text: "Design and build pages (frontend)",
    answer: { choices: ["Design and build pages (frontend)"] },
  });
  const summary = await turn(user, id, { text: "2", answer: { scale: 2 } });
  return { id, summary, done: await turn(user, id, { text: "Yes, that fits.", answer: { confirm: true } }) };
}

async function fixture() {
  const owner = await signup(ctx.app);
  await offerAiToLearners(ctx.app, owner);
  const trainer = await addUser(ctx.app, owner, "trainer");
  const learner = await addUser(ctx.app, owner, "student");
  const colleague = await addUser(ctx.app, owner, "student");
  const web = await draftCourse(ctx.app, trainer.token, "Building websites with HTML and CSS");
  await call(trainer, "POST", `/v1/courses/${web.course.id}/publish`, {});
  const other = await draftCourse(ctx.app, trainer.token, "Kubernetes Networking");
  await call(trainer, "POST", `/v1/courses/${other.course.id}/publish`, {});
  return {
    owner,
    trainer,
    learner,
    colleague,
    web: web.course.id as string,
    other: other.course.id as string,
    tenantId: owner.user.tenantId,
  };
}

describe("from the confirmed wish to courses (ADR 0144)", () => {
  it("finds the courses that fit the wish and says why", async () => {
    const f = await fixture();
    const { done } = await confirmedWish(f.learner);
    expect(done.wish?.status).toBe("matched");
    expect(done.message.text).toBe("Here is what I found for you.");
    expect(done.message.ui).toMatchObject({
      type: "courses",
      courses: [
        expect.objectContaining({
          courseId: f.web,
          source: "mine",
          fit: "good",
          reason: "It teaches what you want.",
          href: `/courses/${f.web}`,
          onPath: false,
        }),
      ],
    });
    // Only what the wish's words reach: not the Kubernetes course.
    expect((done.message.ui as { courses: { courseId: string }[] }).courses.map((c) => c.courseId)).not.toContain(
      f.other,
    );
  });

  it("keeps the learning path for the learner alone, and Pro takes it into the planner", async () => {
    const f = await fixture();
    const { done } = await confirmedWish(f.learner);
    const added = await call(f.learner, "POST", "/v1/companion/path", {
      courseId: f.web,
      wishId: done.wish!.id,
      reason: "It teaches what you want.",
    });
    expect(added.statusCode, added.body).toBe(200);
    expect(added.json().steps).toEqual([
      expect.objectContaining({
        courseId: f.web,
        title: "Building websites with HTML and CSS",
        position: 1,
        progress: 0,
        reason: "It teaches what you want.",
      }),
    ]);
    // Twice is once.
    expect((await call(f.learner, "POST", "/v1/companion/path", { courseId: f.web })).json().steps).toHaveLength(1);
    expect(
      (await call(f.learner, "POST", "/v1/companion/path", { courseId: "00000000-0000-4000-8000-000000000000" }))
        .statusCode,
    ).toBe(404);

    const view = (await call(f.learner, "GET", "/v1/companion/memory")).json() as CompanionMemoryView;
    expect(view.path.map((s) => s.courseId)).toEqual([f.web]);
    for (const other of [f.owner, f.colleague, f.trainer]) {
      expect(((await call(other, "GET", "/v1/companion/memory")).json() as CompanionMemoryView).path).toEqual([]);
      expect((await call(other, "DELETE", `/v1/companion/path/${view.path[0]!.id}`)).statusCode).toBe(404);
    }
    const [raw] = await withTenant(
      ctx.services.sql,
      { tenantId: f.tenantId, userId: f.learner.user.id },
      (tx) => tx<{ reason: string }[]>`select reason from companion_path_steps`,
    );
    expect(raw!.reason).toMatch(/^penc:v1:/);

    // The planner is Pro's.
    expect((await call(f.learner, "POST", "/v1/companion/path/planner")).json().error).toBe("pro_required");
    expect((await call(f.learner, "DELETE", `/v1/companion/path/${view.path[0]!.id}`)).statusCode).toBe(200);
  });

  it("places the learner with questions from checked sources and sets the wish's level", async () => {
    const f = await fixture();
    const { summary } = await confirmedWish(f.learner);
    const wishId = summary.wish!.id;
    // Nothing checked on the topic yet.
    expect((await call(f.learner, "POST", `/v1/companion/wishes/${wishId}/placement`)).json().error).toBe(
      "no_material",
    );

    // A page in the course factory's register: its address, title and licence are kept; the placement reads it now (ADR 0253).
    await ctx.services.sql`
      insert into kit_sources (url, host, title, trust, license, use, status, approval)
      values (${`http://127.0.0.1:${(web.address() as AddressInfo).port}/learn/frontend-website`}, '127.0.0.1', 'Frontend: building a website', 'official', 'cc_by_sa', 'share_alike', 'ok', 'check')
    `;
    const started = await call(f.learner, "POST", `/v1/companion/wishes/${wishId}/placement`);
    expect(started.statusCode, started.body).toBe(201);
    const placement = started.json().placement as Placement;
    expect(placement.questions.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(placement)).not.toContain("correct");
    expect(
      (await call(f.colleague, "POST", `/v1/companion/placements/${placement.id}/answers`, { answers: {} })).statusCode,
    ).toBe(404);

    const answers = Object.fromEntries(placement.questions.map((q) => [q.id, "a"]));
    const result = (
      await call(f.learner, "POST", `/v1/companion/placements/${placement.id}/answers`, { answers })
    ).json() as PlacementResult;
    expect(result).toMatchObject({ score: 1, level: "advanced" });
    const view = (await call(f.learner, "GET", "/v1/companion/memory")).json() as CompanionMemoryView;
    expect(view.wishes.find((w) => w.id === wishId)?.wish).toMatchObject({
      level: "advanced",
      prior: expect.stringContaining(`placement ${placement.questions.length}/${placement.questions.length}`),
    });
    expect(view.memories.some((m) => m.kind === "prior" && m.text.startsWith("Placement on"))).toBe(true);
  });
});
