import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CreateEnvironmentRequest,
  type ClassWorkplaceRow,
  type LabProject,
  type LabTask,
  type WorkplaceHistoryView,
} from "@academy/contracts";
import { createEnvironment } from "../src/labs/environments/store.js";
import { runMilestoneTests } from "../src/labs/milestone-tests.js";
import { registerNode } from "../src/labs/nodes.js";
import type { SessionRow } from "../src/labs/sessions.js";
import type { ExecResult } from "../src/labs/session-host.js";
import { recordCheckRun, RUNS_KEPT } from "../src/labs/workplace-history.js";
import { fireQueuedEvents } from "../src/labs/workplace-queue.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * The workplace lab's check history and the class events kept for a learner's next session (ADR 0557). The
 * sessions' exec is stood in for, answering as the workplace app would.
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

/** A class with two learners' copies in a workplace environment, and a lab node for their sessions. */
async function workplaceClass() {
  const sql = ctx.services.sql;
  const trainer = await signup(ctx.app);
  const learners = [await addUser(ctx.app, trainer, "student"), await addUser(ctx.app, trainer, "student")];
  const call = (token: string, method: "GET" | "POST" | "DELETE", url: string, payload?: object) =>
    ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
  const klass = (
    await call(trainer.token, "POST", "/v1/classes", { name: `Office ${randomBytes(2).toString("hex")}` })
  ).json().class as { id: string };
  await call(trainer.token, "POST", `/v1/classes/${klass.id}/members`, { userIds: learners.map((l) => l.user.id) });
  const task = (
    await call(trainer.token, "POST", `/v1/classes/${klass.id}/lab-tasks`, { title: "Inbox", language: "python" })
  ).json().task as LabTask;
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
  const { node } = await registerNode(sql, { name: `wp-node-${randomBytes(3).toString("hex")}` });
  const startSession = async (i: number) => {
    const [s] = await sql<SessionRow[]>`
      insert into lab_sessions (tenant_id, project_id, user_id, node_id, image, spec, status)
      values (${trainer.user.tenantId}, ${copies[i]!.id}, ${learners[i]!.user.id}, ${node.id}, 'academy-lab/workplace:latest',
              ${sql.json({ modelBridge: true } as never)}, 'running')
      returning *`;
    return s!;
  };
  return { sql, trainer, learners, call, klass, copies, startSession };
}

/** Stands in for the sessions' exec; `answer` decides per command line. */
function standIn(answer: (line: string, session: SessionRow) => ExecResult) {
  const sessions = ctx.services.labSessions;
  const lines: string[] = [];
  // The app's arguments (ADR 0558), joined with blanks here.
  const execArgv = sessions.execArgv.bind(sessions);
  sessions.execArgv = async (s, argv) => {
    const line = argv.join(" ");
    lines.push(line);
    return answer(line, s);
  };
  return { lines, restore: () => (sessions.execArgv = execArgv) };
}

const checksJson = (passed: Record<string, boolean>) =>
  JSON.stringify({
    version: 1,
    scenario: "Inbox triage",
    checks: Object.entries(passed).map(([key, p]) => ({ key, title: `Check ${key}`, passed: p, message: "" })),
  });
const eventsJson = (names: string[]) =>
  JSON.stringify({ version: 1, events: names.map((name) => ({ name, title: `Event ${name}`, manual: true })) });

describe("the workplace check history", () => {
  it("keeps every check run per learner, with what changed, for the learner and the class's trainers only", async () => {
    const w = await workplaceClass();
    await w.startSession(0);
    let state: Record<string, boolean> = { reply: false, invite: true };
    const exec = standIn((line) =>
      line === "workplace checks --json" ? ran(checksJson(state)) : ran("the app is not up", 2),
    );
    try {
      const first = await w.call(w.trainer.token, "POST", `/v1/classes/${w.klass.id}/workplace/checks`);
      expect(first.statusCode, first.body).toBe(200);
      state = { reply: true, invite: true, archive: false };
      // One learner checked alone.
      const one = await w.call(
        w.trainer.token,
        "POST",
        `/v1/classes/${w.klass.id}/workplace/checks/${w.copies[0]!.id}`,
      );
      expect(one.statusCode, one.body).toBe(200);
      expect(one.json() as ClassWorkplaceRow).toMatchObject({
        projectId: w.copies[0]!.id,
        last: { ok: true, passed: 2, total: 3 },
        queued: 0,
      });
      // A copy that isn't the class's: not found.
      const elsewhere = await w.call(
        w.trainer.token,
        "POST",
        `/v1/classes/${w.klass.id}/workplace/checks/${randomUUID()}`,
      );
      expect(elsewhere.statusCode).toBe(404);
    } finally {
      exec.restore();
    }

    const url = `/v1/lab-projects/${w.copies[0]!.id}/workplace-history`;
    const mine = await w.call(w.learners[0]!.token, "GET", url);
    expect(mine.statusCode, mine.body).toBe(200);
    const history = mine.json() as WorkplaceHistoryView;
    expect(history.runs.map((r) => [r.trigger, r.passed, r.total, r.scenario])).toEqual([
      ["learner", 2, 3, "Inbox triage"],
      ["class", 1, 2, "Inbox triage"],
    ]);
    expect(history.runs[0]!.by).toBe(w.trainer.user.name);
    // reply now passes, archive is new; invite didn't change.
    expect(history.runs[0]!.changes).toEqual([
      { key: "reply", title: "Check reply", passed: true },
      { key: "archive", title: "Check archive", passed: false },
    ]);
    expect(history.runs[1]!.changes).toBeNull();
    expect((await w.call(w.trainer.token, "GET", url)).statusCode).toBe(200);
    // Paging back.
    const page = (await w.call(w.trainer.token, "GET", `${url}?limit=1`)).json() as WorkplaceHistoryView;
    expect(page.runs).toHaveLength(1);
    const older = (
      await w.call(w.trainer.token, "GET", `${url}?limit=1&before=${page.next}`)
    ).json() as WorkplaceHistoryView;
    expect(older.runs.map((r) => r.trigger)).toEqual(["class"]);

    // Nobody else: the other learner, another trainer of the organisation, another organisation.
    expect((await w.call(w.learners[1]!.token, "GET", url)).statusCode).toBe(404);
    const otherTrainer = await addUser(ctx.app, w.trainer, "trainer");
    expect((await w.call(otherTrainer.token, "GET", url)).statusCode).toBe(404);
    const stranger = await signup(ctx.app);
    expect((await w.call(stranger.token, "GET", url)).statusCode).toBe(404);
    // An editor of the shared copy doesn't see it either.
    await w.sql`insert into lab_project_members (tenant_id, project_id, user_id, role)
      values (${w.trainer.user.tenantId}, ${w.copies[0]!.id}, ${w.learners[1]!.user.id}, 'editor')`;
    expect((await w.call(w.learners[1]!.token, "GET", url)).statusCode).toBe(404);

    // The class overview shows the newest run.
    const list = (await w.call(w.trainer.token, "GET", `/v1/classes/${w.klass.id}/workplace`)).json();
    const row = (list.rows as ClassWorkplaceRow[]).find((r) => r.projectId === w.copies[0]!.id)!;
    expect(row.last).toMatchObject({ ok: true, passed: 2, total: 3 });
    expect((list.rows as ClassWorkplaceRow[]).find((r) => r.projectId === w.copies[1]!.id)!.last).toBeNull();
  });

  it("keeps a run the app couldn't answer, and at most the newest runs per project", async () => {
    const w = await workplaceClass();
    const project = { tenantId: w.trainer.user.tenantId, projectId: w.copies[1]!.id, sessionId: null };
    await recordCheckRun(w.sql, {
      ...project,
      trigger: "class",
      by: null,
      read: { ok: false, reason: "the workplace app is not running" },
    });
    for (let i = 0; i < RUNS_KEPT + 4; i++)
      await recordCheckRun(w.sql, {
        ...project,
        trigger: "milestone",
        milestoneKey: "m1",
        by: { userId: w.learners[1]!.user.id },
        read: { ok: true, scenario: "s", checks: [{ key: "a", title: "A", passed: i % 2 === 0, message: "" }] },
      });
    const [kept] = await w.sql<{ n: number; failed: number }[]>`
      select count(*)::int as n, count(*) filter (where not ok)::int as failed
      from lab_workplace_check_runs where project_id = ${w.copies[1]!.id}`;
    expect(kept).toEqual({ n: RUNS_KEPT, failed: 0 });
    // With the project, its runs go.
    await w.sql`delete from lab_projects where id = ${w.copies[1]!.id}`;
    const [gone] = await w.sql<{ n: number }[]>`
      select count(*)::int as n from lab_workplace_check_runs where project_id = ${w.copies[1]!.id}`;
    expect(gone!.n).toBe(0);
  });

  it("hands a milestone's workplace read to the history", async () => {
    const reads: unknown[] = [];
    const results = await runMilestoneTests(
      {
        exec: async () => ran("", 2),
        execArgv: async () => ran(checksJson({ reply: true })),
        tunnel: () => Promise.reject(new Error("no tunnel")),
        files: async () => ({}),
        actions: {},
        webPort: null,
        language: "python",
        onWorkplace: (read) => reads.push(read),
      },
      [{ key: "w", title: "Workplace", adapter: "workplace", expect: {} } as never],
    );
    expect(results[0]!.passed).toBe(true);
    expect(reads).toEqual([
      {
        ok: true,
        scenario: "Inbox triage",
        checks: [{ key: "reply", title: "Check reply", passed: true, message: "" }],
      },
    ]);
  });
});

describe("class events kept for the next session", () => {
  it("keeps an event for learners without a session, fires it once at their next start, and lets trainers cancel", async () => {
    const w = await workplaceClass();
    await w.startSession(0);
    const listed = ["ceo-mail", "late-invite"];
    const exec = standIn((line) => {
      if (line === "workplace events --json") return ran(eventsJson(listed));
      if (line.startsWith("workplace event --json ")) return ran(JSON.stringify({ ok: true }));
      return ran("", 2);
    });
    const send = (name: string, queue: boolean, token = w.trainer.token) =>
      w.call(token, "POST", `/v1/classes/${w.klass.id}/workplace/events/${encodeURIComponent(name)}`, { queue });
    const unlock = (name: string) => ctx.services.redis.del(`lab:class-event:${w.klass.id}:${name}`);
    try {
      // Hostile names never get kept.
      for (const bad of ["x; rm -rf /", "$(id)", "`id`", "a\nb", "'", "../x", "CEO"])
        expect((await send(bad, true)).statusCode).toBe(400);
      // A name the class's scenario doesn't list isn't kept either.
      const unknown = await send("not-listed", true);
      expect(unknown.statusCode).toBe(409);
      expect(unknown.json().error).toBe("workplace_event_unknown");
      // A learner can't send.
      expect((await send("ceo-mail", true, w.learners[0]!.token)).statusCode).toBe(403);

      const sent = await send("ceo-mail", true);
      expect(sent.statusCode, sent.body).toBe(200);
      const outcome = (r: { projectId: string; outcome: string }) => [r.projectId, r.outcome];
      expect(sent.json().results.map(outcome)).toEqual(
        expect.arrayContaining([
          [w.copies[0]!.id, "fired"],
          [w.copies[1]!.id, "queued"],
        ]),
      );
      await unlock("ceo-mail");
      const again = await send("ceo-mail", true);
      expect(again.json().results.map(outcome)).toEqual(expect.arrayContaining([[w.copies[1]!.id, "already_queued"]]));
      const [audited] = await w.sql<{ details: Record<string, unknown> }[]>`
        select details from audit_log where tenant_id = ${w.trainer.user.tenantId} and action = 'class.workplace_event'
        order by id limit 1`;
      expect(audited!.details).toMatchObject({ event: "ceo-mail", fired: 1, queued: 1, noSession: 0 });
      expect(JSON.stringify(audited!.details)).not.toContain(w.copies[1]!.id);

      // Two more for the second learner: one dropped (gone from the scenario), one expired.
      await send("late-invite", true);
      const tenant = w.trainer.user.tenantId;
      await w.sql`insert into lab_workplace_queued_events (tenant_id, project_id, class_id, name, title, queued_by)
        values (${tenant}, ${w.copies[1]!.id}, ${w.klass.id}, 'old-event', 'Old', ${w.trainer.user.id})`;
      await w.sql`update lab_workplace_queued_events set expires_at = now() - interval '1 minute'
        where project_id = ${w.copies[1]!.id} and name = 'late-invite'`;

      // The trainer sees them waiting in the overview and the learner's history.
      const overview = (await w.call(w.trainer.token, "GET", `/v1/classes/${w.klass.id}/workplace`)).json();
      expect((overview.rows as ClassWorkplaceRow[]).find((r) => r.projectId === w.copies[1]!.id)!.queued).toBe(2);
      const before = (
        await w.call(w.trainer.token, "GET", `/v1/lab-projects/${w.copies[1]!.id}/workplace-history`)
      ).json() as WorkplaceHistoryView;
      expect(Object.fromEntries(before.queued.map((q) => [q.name, q.status]))).toEqual({
        "ceo-mail": "queued",
        "late-invite": "expired",
        "old-event": "queued",
      });

      // The second learner starts: the waiting event goes in once the app answers.
      exec.lines.length = 0;
      const session = await w.startSession(1);
      await fireQueuedEvents({ sql: w.sql, sessions: ctx.services.labSessions, log: { error: () => {} } }, session, {
        tries: 2,
        pauseMs: 1,
      });
      expect(exec.lines.filter((l) => l.startsWith("workplace event "))).toEqual(["workplace event --json ceo-mail"]);
      const after = (
        await w.call(w.trainer.token, "GET", `/v1/lab-projects/${w.copies[1]!.id}/workplace-history`)
      ).json() as WorkplaceHistoryView;
      // The learner reads their own history, but never what waits for them (it would give the exercise away).
      const own = await w.call(w.learners[1]!.token, "GET", `/v1/lab-projects/${w.copies[1]!.id}/workplace-history`);
      expect(own.statusCode, own.body).toBe(200);
      expect((own.json() as WorkplaceHistoryView).queued).toEqual([]);
      // The other learner of the class doesn't reach it.
      const other = await w.call(w.learners[0]!.token, "GET", `/v1/lab-projects/${w.copies[1]!.id}/workplace-history`);
      expect(other.statusCode).toBe(404);
      expect(Object.fromEntries(after.queued.map((q) => [q.name, q.status]))).toEqual({
        "ceo-mail": "fired",
        "late-invite": "expired",
        "old-event": "dropped",
      });
      // A second start fires nothing again.
      exec.lines.length = 0;
      await fireQueuedEvents({ sql: w.sql, sessions: ctx.services.labSessions, log: { error: () => {} } }, session, {
        tries: 1,
      });
      expect(exec.lines).toEqual([]);

      // Cancelling: only a waiting one, only by the class's trainer.
      await w.sql`update lab_sessions set status = 'stopped' where project_id = ${w.copies[1]!.id}`;
      await unlock("late-invite");
      await send("late-invite", true);
      const waiting = (
        (
          await w.call(w.trainer.token, "GET", `/v1/lab-projects/${w.copies[1]!.id}/workplace-history`)
        ).json() as WorkplaceHistoryView
      ).queued.find((q) => q.status === "queued")!;
      const cancelUrl = `/v1/classes/${w.klass.id}/workplace/queued/${waiting.id}`;
      expect((await w.call(w.learners[1]!.token, "DELETE", cancelUrl)).statusCode).toBe(403);
      const otherTrainer = await addUser(ctx.app, w.trainer, "trainer");
      expect((await w.call(otherTrainer.token, "DELETE", cancelUrl)).statusCode).toBe(404);
      expect((await w.call(w.trainer.token, "DELETE", cancelUrl)).statusCode).toBe(200);
      expect((await w.call(w.trainer.token, "DELETE", cancelUrl)).statusCode).toBe(404);
      const [cancelled] = await w.sql<{ details: Record<string, unknown> }[]>`
        select details from audit_log where tenant_id = ${tenant} and action = 'class.workplace_event_cancelled'`;
      expect(cancelled!.details).toEqual({ event: "late-invite", cancelled: 1 });
    } finally {
      exec.restore();
    }
  });

  it("offers the class's events last read while no session runs, and keeps them for everyone", async () => {
    const w = await workplaceClass();
    const session = await w.startSession(0);
    const exec = standIn((line) =>
      line === "workplace events --json" ? ran(eventsJson(["ceo-mail"])) : ran(JSON.stringify({ ok: true })),
    );
    try {
      // Read once while a session runs, then it stops.
      await w.call(w.trainer.token, "GET", `/v1/classes/${w.klass.id}/workplace/events`);
      await w.sql`update lab_sessions set status = 'stopped' where id = ${session.id}`;
      const view = (await w.call(w.trainer.token, "GET", `/v1/classes/${w.klass.id}/workplace/events`)).json();
      expect(view).toMatchObject({ sessions: 0, events: [{ name: "ceo-mail", title: "Event ceo-mail" }] });
      expect(view.seenAt).not.toBeNull();
      exec.lines.length = 0;
      const sent = await w.call(w.trainer.token, "POST", `/v1/classes/${w.klass.id}/workplace/events/ceo-mail`, {
        queue: true,
      });
      expect(sent.json().results.map((r: { outcome: string }) => r.outcome)).toEqual(["queued", "queued"]);
      expect(exec.lines.filter((l) => l.startsWith("workplace event "))).toEqual([]);
    } finally {
      exec.restore();
    }
  });
});
