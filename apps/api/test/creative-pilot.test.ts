import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CreativeSpace } from "@academy/contracts";
import {
  bearer,
  createTestApp,
  operatorSession,
  consoleStandIn,
  type ConsoleStandIn,
  signup,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";

/**
 * A digital pilot project end to end: from briefing to an accepted submission
 * in one design class, with a separate organisation that must see none of it. The project with a
 * material kit runs in an organisation's class room (creative-classroom-kits.test.ts).
 */
let ctx: TestContext,
  admin: ConsoleStandIn,
  trainer: AuthResponse,
  student: AuthResponse,
  classmate: AuthResponse,
  space: CreativeSpace;
const IP = "198.51.100.50";
const call = (u: AuthResponse, method: "GET" | "POST" | "PATCH" | "PUT", url: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(u.token),
    remoteAddress: IP,
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
const base = () => "/v1/creative/spaces/" + space.id;
const me = async (u: AuthResponse) =>
  ((await call(u, "GET", base())).json().members as { id: string; me: boolean }[]).find((m) => m.me)!.id;

beforeAll(async () => {
  ctx = await createTestApp();
  admin = consoleStandIn(ctx);
  const person = () => operatorSession(ctx, uniqueSlug("pilot") + "@creative.test", IP);
  [trainer, student, classmate] = await Promise.all([person(), person(), person()]);
  await admin.creative(true);
  expect((await admin.trainer(trainer.user.email, true)).statusCode).toBe(200);
  space = (
    await call(trainer, "POST", "/v1/creative/spaces", {
      scope: "platform",
      kind: "class",
      title: "Visuelle Kommunikation",
    })
  ).json().space;
  for (const [u, role] of [
    [student, "student"],
    [classmate, "student"],
  ] as const) {
    expect((await call(trainer, "POST", base() + "/members", { email: u.user.email, role })).statusCode).toBe(201);
    expect((await call(u, "POST", base() + "/accept")).statusCode).toBe(200);
  }
}, 120000);
afterAll(async () => {
  if (ctx && admin) await admin.creative(false);
  await ctx?.close();
});

describe("pilot: a digital design project", () => {
  it("goes from briefing through a private board and a shared version to an accepted submission", async () => {
    const reviewerId = await me(trainer);
    const project = (
      await call(trainer, "POST", base() + "/projects", {
        title: "Plakat",
        briefing: "Ein Plakat für die Ausstellung.",
      })
    ).json().project;
    const tasks = (
      await call(trainer, "POST", base() + "/projects/" + project.id + "/tasks", {
        title: "Erster Entwurf",
        description: "Eine feste Version abgeben.",
        reviewerId,
      })
    ).json().tasks;
    const task = tasks[0];
    // Private first: the board is the student's alone.
    const board = (await call(student, "POST", base() + "/artifacts", { kind: "whiteboard", title: "Skizzen" })).json()
      .artifact;
    const url = base() + "/artifacts/" + board.id;
    expect((await call(trainer, "GET", url)).statusCode).toBe(404);
    expect((await call(classmate, "GET", url + "/board")).statusCode).toBe(404);
    const drawn = await call(student, "POST", url + "/board", {
      elements: [
        {
          id: "frame",
          type: "rectangle",
          version: 1,
          versionNonce: 7,
          isDeleted: false,
          x: 0,
          y: 0,
          width: 400,
          height: 600,
        },
      ],
      files: {},
    });
    expect(drawn.statusCode, drawn.body).toBe(200);
    // A flow of the idea as a diagram, private as well.
    const flow = (await call(student, "POST", base() + "/artifacts", { kind: "mermaid", title: "Ablauf" })).json();
    const saved = await call(student, "PATCH", base() + "/artifacts/" + flow.artifact.id, {
      revision: flow.artifact.revision,
      content: { ...flow.content, source: ["flowchart TD", "  Idee --> Skizze --> Feedback"].join("\n") },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect((await call(trainer, "GET", base() + "/artifacts/" + flow.artifact.id)).statusCode).toBe(404);
    const detail = (await call(student, "GET", url)).json();
    const version = (await call(student, "POST", url + "/versions", { revision: detail.artifact.revision })).json()
      .version;
    // Submitting shares exactly this version with the named trainer, nothing else.
    const submitted = await call(
      student,
      "POST",
      base() + "/projects/" + project.id + "/tasks/" + task.id + "/submissions",
      {
        requestId: randomUUID(),
        versionId: version.id,
        reviewerId,
        reflection: "Kontrast zuerst, dann Schrift.",
        shareWithReviewer: true,
      },
    );
    expect(submitted.statusCode, submitted.body).toBe(201);
    expect((await call(trainer, "GET", base() + "/reviews/" + version.id)).statusCode).toBe(200);
    expect((await call(trainer, "GET", url)).statusCode).toBe(404);
    expect((await call(classmate, "GET", base() + "/reviews/" + version.id)).statusCode).toBe(404);
    expect(
      (
        await call(trainer, "POST", base() + "/reviews/" + version.id + "/feedback", {
          body: "Die Hierarchie trägt; die Schrift ist zu klein.",
        })
      ).statusCode,
    ).toBe(201);
    const submission = submitted.json().submissions[0];
    const reviewed = await call(
      trainer,
      "PATCH",
      base() + "/projects/" + project.id + "/tasks/" + task.id + "/submissions/" + submission.id,
      { revision: 1, decision: "accepted", feedback: "Angenommen." },
    );
    expect(reviewed.statusCode, reviewed.body).toBe(200);
    // Later work does not change what was submitted.
    await call(student, "POST", url + "/board", {
      elements: [
        {
          id: "title",
          type: "rectangle",
          version: 1,
          versionNonce: 8,
          isDeleted: false,
          x: 10,
          y: 10,
          width: 100,
          height: 20,
        },
      ],
      files: {},
    });
    expect((await call(trainer, "GET", base() + "/reviews/" + version.id)).json().content.elements).toHaveLength(1);
  });
});

describe("pilot: isolation", () => {
  it("shows nothing of the class to another organisation", async () => {
    const org = await signup(ctx.app);
    expect((await call(org, "GET", base())).statusCode).toBeGreaterThanOrEqual(403);
    expect((await call(org, "GET", base() + "/artifacts")).statusCode).toBeGreaterThanOrEqual(403);
  });
});
