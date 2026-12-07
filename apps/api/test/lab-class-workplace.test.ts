import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CreateEnvironmentRequest, type ClassWorkplaceView, type LabProject, type LabTask } from "@academy/contracts";
import { createEnvironment } from "../src/labs/environments/store.js";
import { registerNode } from "../src/labs/nodes.js";
import type { ExecResult } from "../src/labs/session-host.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * A class's workplace lab for its trainers (ADR 0554): its learners' copies, their scenario checks read now, and a
 * manual event sent to all running sessions; only the class's teachers. The session's exec is stood in for.
 */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const ran = (stdout: string, exitCode = 0): ExecResult => ({
  exitCode,
  stdout,
  stderr: "",
  durationMs: 1,
  timedOut: false,
});

describe("a class's workplace lab", () => {
  it("shows its trainers the copies, reads their checks, and sends an event to the running sessions", async () => {
    const sql = ctx.services.sql;
    const trainer = await signup(ctx.app);
    const learners = [await addUser(ctx.app, trainer, "student"), await addUser(ctx.app, trainer, "student")];
    const call = (token: string, method: "GET" | "POST", url: string, payload?: object) =>
      ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
    const klass = (
      await call(trainer.token, "POST", "/v1/classes", { name: `Office ${randomBytes(2).toString("hex")}` })
    ).json().class;
    await call(trainer.token, "POST", `/v1/classes/${klass.id}/members`, { userIds: learners.map((l) => l.user.id) });
    const task = (
      await call(trainer.token, "POST", `/v1/classes/${klass.id}/lab-tasks`, { title: "Inbox", language: "python" })
    ).json().task as LabTask;
    // The workplace environment (its base has the model bridge), given to the learners' copies.
    const envId = await createEnvironment(
      sql,
      {
        tenantId: null,
        ...CreateEnvironmentRequest.parse({
          key: `wp-${randomBytes(3).toString("hex")}`,
          title: "Workplace lab",
          spec: { base: "workplace-1", preview: { kind: "web-http" } },
        }),
      },
      null,
    );
    const [version] = await sql<{ id: string }[]>`
      select id from lab_environment_versions where environment_id = ${envId} order by version desc limit 1`;
    const copies: LabProject[] = [];
    for (const l of learners) {
      const copy = (await call(l.token, "POST", `/v1/lab-tasks/${task.id}/project`)).json().project as LabProject;
      await sql`update lab_projects set environment_version_id = ${version!.id} where id = ${copy.id}`;
      copies.push(copy);
    }

    const list = await call(trainer.token, "GET", `/v1/classes/${klass.id}/workplace`);
    expect(list.statusCode, list.body).toBe(200);
    expect((list.json() as ClassWorkplaceView).rows.map((r) => [r.taskTitle, r.running])).toEqual([
      ["Inbox", false],
      ["Inbox", false],
    ]);
    // Nobody else: another trainer of the organisation, a learner, another organisation.
    const otherTrainer = await addUser(ctx.app, trainer, "trainer");
    expect((await call(otherTrainer.token, "GET", `/v1/classes/${klass.id}/workplace`)).statusCode).toBe(404);
    expect((await call(learners[0]!.token, "GET", `/v1/classes/${klass.id}/workplace`)).statusCode).toBe(403);
    const stranger = await signup(ctx.app);
    expect((await call(stranger.token, "GET", `/v1/classes/${klass.id}/workplace`)).statusCode).toBe(404);

    // The first learner's session runs; its exec answers as the workplace app would.
    const { node } = await registerNode(sql, { name: `wp-node-${randomBytes(3).toString("hex")}` });
    await sql`
      insert into lab_sessions (tenant_id, project_id, user_id, node_id, image, spec, status)
      values (${trainer.user.tenantId}, ${copies[0]!.id}, ${learners[0]!.user.id}, ${node.id}, 'academy-lab/workplace:latest',
              ${sql.json({ modelBridge: true } as never)}, 'running')`;
    const sessions = ctx.services.labSessions;
    const commands: string[] = [];
    // The app's arguments (ADR 0558), joined with blanks here.
    const execArgv = sessions.execArgv.bind(sessions);
    sessions.execArgv = async (_s, argv) => {
      const command = argv.join(" ");
      commands.push(command);
      if (command === "workplace checks --json")
        return ran(
          JSON.stringify({ version: 1, checks: [{ key: "reply", title: "Reply sent", passed: true, message: "" }] }),
        );
      if (command === "workplace events --json")
        return ran(
          JSON.stringify({ version: 1, events: [{ name: "ceo-mail", title: "Mail from the CEO", manual: true }] }),
        );
      if (command === "workplace event --json ceo-mail") return ran(JSON.stringify({ ok: true, name: "ceo-mail" }));
      return ran("", 2);
    };
    try {
      const checked = (
        await call(trainer.token, "POST", `/v1/classes/${klass.id}/workplace/checks`)
      ).json() as ClassWorkplaceView;
      expect(checked.checkedAt).not.toBeNull();
      const mine = checked.rows.find((r) => r.projectId === copies[0]!.id)!;
      expect(mine).toMatchObject({ running: true, checks: [{ key: "reply", passed: true }], checkError: null });
      // Each read is kept for the learner's history (ADR 0557).
      expect(mine.last).toMatchObject({ ok: true, passed: 1, total: 1 });
      expect(checked.rows.find((r) => r.projectId === copies[1]!.id)).toMatchObject({ running: false, checks: null });

      const events = (await call(trainer.token, "GET", `/v1/classes/${klass.id}/workplace/events`)).json();
      expect(events).toEqual({
        events: [{ name: "ceo-mail", title: "Mail from the CEO" }],
        sessions: 1,
        reason: null,
        seenAt: null,
      });

      expect(
        (await call(trainer.token, "POST", `/v1/classes/${klass.id}/workplace/events/BAD%20NAME`)).statusCode,
      ).toBe(400);
      const fired = await call(trainer.token, "POST", `/v1/classes/${klass.id}/workplace/events/ceo-mail`);
      expect(fired.statusCode, fired.body).toBe(200);
      expect(fired.json().results.map((r: { projectId: string; outcome: string }) => [r.projectId, r.outcome])).toEqual(
        expect.arrayContaining([
          [copies[0]!.id, "fired"],
          [copies[1]!.id, "no_session"],
        ]),
      );
      const [kept] = await sql<{ details: Record<string, unknown> }[]>`
        select details from audit_log where tenant_id = ${trainer.user.tenantId} and action = 'class.workplace_event'`;
      expect(kept!.details).toEqual({
        event: "ceo-mail",
        sessions: 1,
        fired: 1,
        noSession: 1,
        failed: 0,
        queued: 0,
        alreadyQueued: 0,
      });
      // A second click within half a minute sends nothing.
      const again = await call(trainer.token, "POST", `/v1/classes/${klass.id}/workplace/events/ceo-mail`);
      expect(again.statusCode).toBe(429);
      expect(again.json().error).toBe("workplace_event_busy");
      expect(commands.filter((c) => c.startsWith("workplace event "))).toEqual(["workplace event --json ceo-mail"]);
    } finally {
      sessions.execArgv = execArgv;
    }
  });
});
