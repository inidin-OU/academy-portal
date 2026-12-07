import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CreativeSpace, CreativePerceptionDetail } from "@academy/contracts";
import {
  bearer,
  createTestApp,
  operatorSession,
  consoleStandIn,
  type ConsoleStandIn,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";
import { creativeActor, withCreative } from "../src/modules/creative/access.js";
import type { Claims } from "../src/auth/plugin.js";
let ctx: TestContext,
  admin: ConsoleStandIn,
  trainer: AuthResponse,
  student: AuthResponse,
  peer: AuthResponse,
  viewer: AuthResponse,
  space: CreativeSpace;
const IP = "198.51.100.43",
  INTENT = "The shape should communicate calm and durability.";
const call = (u: AuthResponse, method: "GET" | "POST" | "PATCH" | "PUT", url: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(u.token),
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
const base = () => "/v1/creative/spaces/" + space.id;
const actor = (u: AuthResponse) => creativeActor(ctx.services.sql, ctx.app.jwt.verify<Claims>(u.token));
async function invite(u: AuthResponse, role = "student") {
  expect((await call(trainer, "POST", base() + "/members", { email: u.user.email, role })).statusCode).toBe(201);
  expect((await call(u, "POST", base() + "/accept")).statusCode).toBe(200);
}
async function create() {
  const draft = await call(student, "POST", base() + "/artifacts", { kind: "document", title: "Perception study" });
  expect(draft.statusCode, draft.body).toBe(201);
  const artifactId = draft.json().artifact.id as string;
  const version = await call(student, "POST", base() + "/artifacts/" + artifactId + "/versions", { revision: 1 });
  expect(version.statusCode, version.body).toBe(201);
  const versionId = version.json().version.id as string;
  const url = base() + "/reviews/" + versionId;
  expect(
    (await call(student, "PUT", url + "/sharing", { revision: 1, spaceRead: true, spaceComment: true, members: [] }))
      .statusCode,
  ).toBe(200);
  const created = await call(student, "POST", url + "/tests", {
    title: "First impression",
    intent: INTENT,
    questions: [
      { prompt: "What does this design communicate?", kind: "text" },
      { prompt: "How clear is the hierarchy?", kind: "scale" },
    ],
  });
  expect(created.statusCode, created.body).toBe(201);
  const data = created.json() as CreativePerceptionDetail;
  return { url: url + "/tests/" + data.test.id, versionUrl: url, artifactId, data };
}
const answers = (d: CreativePerceptionDetail) => ({
  answers: [
    { questionId: d.questions[0]!.id, value: "It feels calm and stable." },
    { questionId: d.questions[1]!.id, value: 4 },
  ],
});
beforeAll(async () => {
  ctx = await createTestApp();
  admin = consoleStandIn(ctx);
  const p = await Promise.all(
    Array.from({ length: 4 }, () => operatorSession(ctx, uniqueSlug("perception") + "@creative.test", IP)),
  );
  [trainer, student, peer, viewer] = [p[0]!, p[1]!, p[2]!, p[3]!];
  await admin.creative(true);
  await admin.trainer(trainer.user.email, true);
  const room = await call(trainer, "POST", "/v1/creative/spaces", {
    scope: "platform",
    kind: "class",
    title: "Perception class",
  });
  expect(room.statusCode, room.body).toBe(201);
  space = room.json().space;
  await invite(student);
  await invite(peer);
  await invite(viewer, "viewer");
}, 60000);
afterAll(async () => {
  if (ctx && admin) await admin.creative(false);
  await ctx?.close();
});
describe("Creative perception tests", () => {
  it("keeps the intention out of recipient payloads and database reads before their answer", async () => {
    const { url, versionUrl, data } = await create();
    expect(data.intent).toBe(INTENT);
    const received = await call(trainer, "GET", url);
    expect(received.statusCode, received.body).toBe(200);
    expect(received.json()).toMatchObject({ intent: null, responses: [], test: { mine: false, canRespond: true } });
    expect(received.body).not.toContain(INTENT);
    const list = await call(trainer, "GET", versionUrl + "/tests");
    expect(list.body).not.toContain(INTENT);
    const a = await actor(trainer);
    expect(
      await withCreative(
        ctx.services.sql,
        a,
        (tx) => tx`select intent from creative_perception_intents where test_id=${data.test.id}`,
      ),
    ).toHaveLength(0);
    expect(
      (
        await call(trainer, "POST", versionUrl + "/tests", {
          title: "Not my version",
          intent: INTENT,
          questions: [{ prompt: "Why?", kind: "text" }],
        })
      ).statusCode,
    ).toBe(403);
    expect(received.headers["cache-control"]).toBe("private, no-store");
  });
  it("reveals the intention only after one durable answer and makes exact retries idempotent", async () => {
    const { url, data } = await create(),
      body = answers(data);
    const results = await Promise.all([
      call(trainer, "POST", url + "/responses", body),
      call(trainer, "POST", url + "/responses", { answers: [...body.answers].reverse() }),
    ]);
    for (const r of results) {
      expect(r.statusCode, r.body).toBe(201);
      expect(r.json().intent).toBe(INTENT);
      expect(r.json().responses).toHaveLength(1);
    }
    expect(
      (
        await call(trainer, "POST", url + "/responses", {
          answers: body.answers.map((a, i) => (i === 0 ? { ...a, value: "Changed after reveal" } : a)),
        })
      ).statusCode,
    ).toBe(409);
    const a = await actor(trainer),
      id = results[0]!.json().responses[0].id;
    await expect(
      withCreative(
        ctx.services.sql,
        a,
        (tx) => tx`update creative_perception_responses set answers='[]'::jsonb where id=${id}`,
      ),
    ).rejects.toMatchObject({ code: "42501" });
    expect(
      await withCreative(
        ctx.services.sql,
        a,
        (tx) => tx`select intent from creative_perception_intents where test_id=${data.test.id}`,
      ),
    ).toHaveLength(1);
  });
  it("keeps other responses private and prevents rewriting the original intention or questions", async () => {
    const { url, data } = await create(),
      body = answers(data);
    await call(trainer, "POST", url + "/responses", body);
    expect((await call(peer, "GET", url)).json()).toMatchObject({ intent: null, responses: [] });
    const p = await call(peer, "POST", url + "/responses", body);
    expect(p.statusCode, p.body).toBe(201);
    expect(p.json().responses).toHaveLength(1);
    expect((await call(student, "GET", url)).json().responses).toHaveLength(2);
    expect((await call(trainer, "GET", url)).json().responses).toHaveLength(1);
    const a = await actor(student);
    await expect(
      withCreative(
        ctx.services.sql,
        a,
        (tx) => tx`update creative_perception_intents set intent='Retrospective claim' where test_id=${data.test.id}`,
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      withCreative(
        ctx.services.sql,
        a,
        (tx) => tx`update creative_perception_tests set title='Changed question context' where id=${data.test.id}`,
      ),
    ).rejects.toMatchObject({ code: "AC004" });
  });
  it("validates question identity, response type, authorship and viewer restrictions", async () => {
    const { url, data } = await create(),
      body = answers(data);
    const invalid = [
      { answers: [body.answers[0]] },
      { answers: [body.answers[0], body.answers[0]] },
      { answers: [body.answers[0], { ...body.answers[1], value: "not a rating" }] },
      { answers: [{ ...body.answers[0], questionId: crypto.randomUUID() }, body.answers[1]] },
      { answers: [body.answers[0], { ...body.answers[1], value: 2.5 }] },
    ];
    for (const value of invalid) expect((await call(trainer, "POST", url + "/responses", value)).statusCode).toBe(400);
    for (const u of [student, viewer]) expect((await call(u, "POST", url + "/responses", body)).statusCode).toBe(403);
    const a = await actor(peer),
      owner = (await call(student, "GET", base())).json().members.find((m: { me: boolean }) => m.me).id;
    await expect(
      withCreative(
        ctx.services.sql,
        a,
        (tx) => tx`insert into creative_perception_responses(test_id,author_id,answers)
   values(${data.test.id},${owner},${tx.json(body.answers)})`,
      ),
    ).rejects.toBeDefined();
  });
  it("lets only the owner close or reopen and keeps existing answers readable", async () => {
    const { url, data } = await create(),
      body = answers(data);
    expect((await call(peer, "PATCH", url, { revision: 1, closed: true })).statusCode).toBe(403);
    expect((await call(student, "PATCH", url, { revision: 1, closed: true })).statusCode).toBe(200);
    expect((await call(trainer, "POST", url + "/responses", body)).statusCode).toBe(403);
    expect((await call(student, "PATCH", url, { revision: 1, closed: false })).statusCode).toBe(409);
    expect((await call(student, "PATCH", url, { revision: 2, closed: false })).statusCode).toBe(200);
    expect((await call(trainer, "POST", url + "/responses", body)).statusCode).toBe(201);
    expect((await call(student, "PATCH", url, { revision: 3, closed: true })).statusCode).toBe(200);
    expect((await call(trainer, "GET", url)).json().intent).toBe(INTENT);
    expect((await call(trainer, "POST", url + "/responses", body)).statusCode).toBe(201);
  });
  it("keeps the fixed version, denies archived writes and honours revocation and scope disable", async () => {
    const { url, versionUrl, artifactId, data } = await create();
    expect(
      (
        await call(student, "PATCH", base() + "/artifacts/" + artifactId, {
          revision: 1,
          content: { text: "A later private idea" },
        })
      ).statusCode,
    ).toBe(200);
    expect((await call(trainer, "GET", versionUrl)).json().content).toEqual({ text: "" });
    await call(trainer, "PATCH", base(), { status: "archived" });
    expect((await call(peer, "POST", url + "/responses", answers(data))).statusCode).toBe(403);
    expect(
      (
        await call(student, "POST", versionUrl + "/tests", {
          title: "No",
          intent: INTENT,
          questions: [{ prompt: "No?", kind: "text" }],
        })
      ).statusCode,
    ).toBe(403);
    await call(trainer, "PATCH", base(), { status: "active" });
    await admin.creative(false);
    expect((await call(trainer, "GET", url)).statusCode).toBe(404);
    await admin.creative(true);
    expect((await call(student, "PUT", versionUrl + "/sharing", { revision: 2, members: [] })).statusCode).toBe(200);
    expect((await call(trainer, "GET", url)).statusCode).toBe(404);
  });
  it("removes a participant's answers on account erasure without exposing another response", async () => {
    const { url, data } = await create(),
      body = answers(data);
    await call(peer, "POST", url + "/responses", body);
    await call(trainer, "POST", url + "/responses", body);
    const a = await actor(peer);
    await ctx.services.sql`delete from accounts where id=${a.accountId}`;
    expect((await call(student, "GET", url)).json().responses).toHaveLength(1);
    expect((await call(trainer, "GET", url)).json()).toMatchObject({ intent: INTENT, test: { canRespond: false } });
  });
});
