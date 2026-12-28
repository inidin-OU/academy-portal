/** The lab runner: runs queued lab code in the sandbox, grades a submission and records the result. */

import {
  LabContent,
  topics,
  type LabHttpRequest,
  type LabIoTest,
  type LabLanguage,
  type LabRun,
  type LabTestResult,
  type Role,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { appendEvent } from "../events/outbox.js";
import type { RealtimeHub } from "../realtime/hub.js";
import * as catalog from "../modules/catalog/repo.js";
import { complete } from "../modules/learning/routes.js";
import { activityId, recordStatement } from "../modules/learning/xapi.js";
import type { Sandbox, SandboxResult } from "./sandbox.js";
import type { Claims } from "../auth/plugin.js";
import { ignorePublishFailure, warnIgnored } from "../logging/ignored.js";

interface Logger {
  error(obj: unknown, msg?: string): void;
}

/** A crashed worker's run is retried once its lease lapses; after this many attempts it fails. */
const MAX_ATTEMPTS = 3;
const LEASE = "60 seconds";
/** A long run (several input/output tests, each compiled) renews its lease this often. */
const LEASE_RENEW_MS = 20_000;
const DEFAULT_TIMEOUT_MS = 5000;
/** Page requests: the web server starts, then each page is answered in turn. */
const HTTP_TIMEOUT_MS = 15_000;

/** A class task's tests and time limit, shaped like a lab lesson's. */
async function taskTests(
  tx: Tx,
  taskId: string,
): Promise<{ tests: string; ioTests: LabIoTest[]; timeoutMs: number } | undefined> {
  const [task] = await tx<
    { tests: string; ioTests: LabIoTest[]; timeoutMs: number }[]
  >`select tests, io_tests, timeout_ms from lab_class_tasks where id = ${taskId}`;
  return task;
}

/** Output as compared by input/output tests: line endings and trailing spaces don't count. */
export function normaliseOutput(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+$/, ""))
    .join("\n")
    .replace(/\n+$/, "");
}

/** The outcome of one input/output test, decided here, outside the sandbox the code ran in. */
export function ioOutcome(test: LabIoTest, result: SandboxResult): LabTestResult {
  if (result.timedOut) return { name: test.name, passed: false, message: "timed out" };
  if (result.exitCode !== 0) {
    const reason = result.stderr.trim().split("\n").slice(-3).join("\n");
    return {
      name: test.name,
      passed: false,
      message: `ended with exit code ${result.exitCode ?? "?"}${reason ? `: ${reason}` : ""}`.slice(0, 2000),
    };
  }
  const passed = normaliseOutput(result.stdout) === normaliseOutput(test.expected);
  return { name: test.name, passed, message: passed ? "" : "the output differs from what was expected" };
}

/** A lab run's row, as the runner and the routes read it. */
export interface LabRunRow {
  id: string;
  tenantId: string;
  userId: string;
  learningObjectId: string | null;
  docId: string | null;
  projectId: string | null;
  taskId: string | null;
  /** A project's other files, and the name of the program among them. */
  files: Record<string, string> | null;
  entry: string | null;
  mode: "run" | "submit";
  language: LabLanguage;
  code: string;
  stdin: string | null;
  /** Pages to request from the project's web server (PHP projects). */
  http: LabHttpRequest[] | null;
  status: LabRun["status"];
  attempts: number;
  result: (Omit<SandboxResult, "tests"> & { tests: LabTestResult[]; error?: string }) | null;
  score: number | null;
  passed: boolean | null;
  createdAt: Date;
}

/** A lab run as the API shows it. */
export const toLabRun = (r: LabRunRow): LabRun => ({
  id: r.id,
  mode: r.mode,
  language: r.language,
  status: r.status,
  learningObjectId: r.learningObjectId,
  docId: r.docId,
  projectId: r.projectId,
  taskId: r.taskId,
  stdout: r.result?.stdout ?? "",
  stderr: r.result?.error ?? r.result?.stderr ?? "",
  exitCode: r.result?.exitCode ?? null,
  timedOut: r.result?.timedOut ?? false,
  durationMs: r.result?.durationMs ?? null,
  tests: r.result?.tests ?? [],
  http: r.result?.http ?? [],
  score: r.score,
  passed: r.passed,
  createdAt: r.createdAt.toISOString(),
});

/** What a run is checked with: unit tests, input/output tests, its time limit, and whether it is graded. */
async function testsOf(
  sql: Sql,
  run: LabRunRow,
): Promise<{ tests: string | undefined; ioTests: LabIoTest[]; timeoutMs: number; graded: boolean }> {
  let tests: string | undefined;
  let ioTests: LabIoTest[] = [];
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  let graded = false;
  if (run.learningObjectId || run.taskId) {
    const lab = run.taskId
      ? await withTenant(sql, { tenantId: run.tenantId }, (tx) => taskTests(tx, run.taskId!))
      : // The lab as the person learns it: through a course that links it, its frozen version (ADR 0559).
        await withTenant(sql, { tenantId: run.tenantId }, (tx) =>
          catalog.learningObjectContext(tx, run.learningObjectId!, run.userId),
        ).then((ctx) => ctx && LabContent.safeParse(ctx.learningObject.content).data);
    if (lab) {
      timeoutMs = lab.timeoutMs;
      if (run.mode === "submit") {
        graded = true;
        ioTests = lab.ioTests;
        // Unit tests when the lab has them, or when it has no tests at all (which then fails, as before).
        if (lab.tests.trim() !== "" || ioTests.length === 0) tests = lab.tests;
      }
    }
  }
  return { tests, ioTests, timeoutMs, graded };
}

/**
 * Executes queued lab runs in the sandbox (HLD §11.4) and grades
 * submissions (HLD §10.5): hidden tests → score → xAPI statement,
 * `assessment.scored` (mastery) and course completion on a pass. Runs are
 * claimed with SKIP LOCKED under a lease, so the pool scales across
 * processes and a crashed worker's run is picked up again.
 */
export class LabRunner {
  private running = false;
  private loops: Promise<void>[] = [];
  private wake: (() => void)[] = [];

  constructor(
    /** policy: the lab policy, read live (the console's, operator/settings.ts): auto runs free learners' code only on remote nodes (ADR 0215). */
    private readonly deps: {
      sql: Sql;
      sandbox: Sandbox;
      hub: RealtimeHub;
      log: Logger;
      pollMs?: number;
      policy: { externalLearners: "true" | "false" | "auto" };
    },
  ) {}

  /** Lets idle workers pick up a newly queued run without waiting for the next poll. */
  notify(): void {
    for (const w of this.wake.splice(0)) w();
  }

  start(concurrency: number): void {
    this.running = true;
    for (let i = 0; i < concurrency; i++) {
      this.loops.push(
        (async () => {
          while (this.running) {
            let worked = false;
            try {
              worked = await this.processNext();
            } catch (err) {
              this.deps.log.error({ err }, "lab worker error");
            }
            if (!worked && this.running) {
              await new Promise<void>((resolve) => {
                const t = setTimeout(resolve, this.deps.pollMs ?? 500);
                this.wake.push(() => {
                  clearTimeout(t);
                  resolve();
                });
              });
            }
          }
        })(),
      );
    }
  }

  async stop(): Promise<void> {
    this.running = false;
    this.notify();
    await Promise.all(this.loops);
    this.loops = [];
  }

  async processNext(): Promise<boolean> {
    // The worker serves every tenant, so it claims as the table owner.
    const [run] = await this.deps.sql<LabRunRow[]>`
      update lab_runs set status = 'running', attempts = attempts + 1, lease_until = now() + ${LEASE}::interval,
        started_at = coalesce(started_at, now())
      where id = (
        select id from lab_runs
        where status = 'queued' or (status = 'running' and lease_until < now())
        order by created_at
        limit 1
        for update skip locked
      )
      returning *
    `;
    if (!run) return false;
    const renew = setInterval(() => {
      this.deps
        .sql`update lab_runs set lease_until = now() + ${LEASE}::interval where id = ${run.id} and status = 'running'`.catch(
        warnIgnored("labs.lease-renew", "a lab run's lease couldn't be renewed: it may be taken over when it runs out"),
      );
    }, LEASE_RENEW_MS);
    try {
      await this.execute(run);
    } catch (err) {
      this.deps.log.error({ err, run: run.id }, "lab run failed");
      if (run.attempts >= MAX_ATTEMPTS) {
        await this.deps.sql`
          update lab_runs set status = 'error', lease_until = null, finished_at = now(),
            result = ${this.deps.sql.json({ stdout: "", stderr: "", exitCode: null, timedOut: false, durationMs: 0, tests: [], error: "the sandbox failed; try again" })}
          where id = ${run.id}
        `;
        await this.publish(run.id, run.tenantId);
      } else {
        await this.deps.sql`update lab_runs set status = 'queued', lease_until = null where id = ${run.id}`;
      }
    } finally {
      clearInterval(renew);
    }
    return true;
  }

  private async execute(run: LabRunRow): Promise<void> {
    const { sql, sandbox } = this.deps;
    const { tests, ioTests, timeoutMs, graded } = await testsOf(sql, run);
    // The run's organisation: its own nodes run it when it has some (ADR 0182).
    // Free learners' code runs apart from the platform's own server (ADR 0215).
    const [author] =
      this.deps.policy.externalLearners === "auto"
        ? await this.deps.sql<{ external: boolean }[]>`select external from users where id = ${run.userId}`
        : [];
    const project = {
      entry: run.entry ?? undefined,
      files: run.files ?? undefined,
      owner: run.tenantId,
      remoteOnly: !!author?.external,
    };
    let first: SandboxResult | undefined;
    if (!graded && run.http?.length) {
      first = await sandbox.execute({
        language: run.language,
        code: run.code,
        ...project,
        http: run.http,
        timeoutMs: Math.max(timeoutMs, HTTP_TIMEOUT_MS),
      });
    } else if (!graded || tests !== undefined) {
      first = await sandbox.execute({
        language: run.language,
        code: run.code,
        ...project,
        tests,
        stdin: graded ? "" : (run.stdin ?? ""),
        timeoutMs,
      });
    }
    // Each input/output test is a run of its own, so one test's run can't touch another's output.
    // Without unit tests, the learner sees the output of the first one.
    const ioResults: LabTestResult[] = [];
    for (const io of ioTests) {
      const ioRun = await sandbox.execute({
        language: run.language,
        code: run.code,
        ...project,
        stdin: io.stdin,
        timeoutMs,
      });
      first ??= ioRun;
      ioResults.push(ioOutcome(io, ioRun));
    }
    const result: SandboxResult = { ...first!, tests: [...first!.tests, ...ioResults] };

    await withTenant(sql, { tenantId: run.tenantId }, async (tx) => {
      const score = graded
        ? result.tests.length
          ? result.tests.filter((t) => t.passed).length / result.tests.length
          : 0
        : null;
      const passed = graded ? result.tests.length > 0 && result.tests.every((t) => t.passed) : null;
      const [saved] = await tx<{ id: string }[]>`
        update lab_runs set status = 'done', lease_until = null, finished_at = now(),
          result = ${tx.json(result as never)}, score = ${score}, passed = ${passed}
        where id = ${run.id} and status = 'running'
        returning id
      `;
      // Another worker finished it after our lease lapsed: keep its result.
      if (!saved || !graded) return;
      // A class task's submission: the tests' outcome, and the decision when the tests decide (ADR 0104).
      if (run.taskId) {
        await tx`
          update lab_task_submissions s set auto_score = ${score}, auto_passed = ${passed},
            status = case when t.review = 'auto' and s.status = 'submitted' then case when ${passed}::boolean then 'passed' else 'failed' end else s.status end,
            graded_at = case when t.review = 'auto' and s.status = 'submitted' then now() else s.graded_at end
          from lab_class_tasks t where s.run_id = ${run.id} and t.id = s.task_id
        `;
        return;
      }
      await this.grade(tx, run, score!, passed!);
    });
    await this.publish(run.id, run.tenantId);
  }

  private async grade(tx: Tx, run: LabRunRow, score: number, passed: boolean): Promise<void> {
    // Learned where the person learns it: a lab of another course through the course that links it (ADR 0559).
    const ctx = await catalog.learningObjectContext(tx, run.learningObjectId!, run.userId);
    const [user] = await tx<
      { name: string; roles: Role[]; email: string }[]
    >`select name, roles, email from users where id = ${run.userId}`;
    if (!ctx || !user) return;
    const claims: Claims = {
      sub: run.userId,
      tid: run.tenantId,
      name: user.name,
      roles: user.roles,
      email: user.email,
    };
    await recordStatement(tx, {
      tenantId: run.tenantId,
      user: { id: run.userId, name: user.name },
      verb: passed ? "passed" : "failed",
      object: { id: activityId.learningObject(ctx.learningObject.id), name: ctx.learningObject.title, type: "lab" },
      courseId: ctx.courseId,
      result: { score: { scaled: score }, success: passed },
    });
    const subject = `learning-objects/${ctx.learningObject.id}`;
    await appendEvent(
      tx,
      run.tenantId,
      "lab.submitted",
      { runId: run.id, learningObjectId: ctx.learningObject.id, userId: run.userId, score, passed },
      subject,
    );
    await appendEvent(
      tx,
      run.tenantId,
      "assessment.scored",
      {
        learningObjectId: ctx.learningObject.id,
        userId: run.userId,
        kind: "lab",
        score,
        passed,
        skillTags: ctx.learningObject.skillTags,
      },
      subject,
    );
    // Only while the person may still learn it: a link ended during the run gives no progress (ADR 0559).
    if (passed && ctx.accessible) await complete(tx, claims, ctx);
  }

  /** Pushes the finished run to its author, and to the hub when it ran a shared code doc. */
  private async publish(runId: string, tenantId: string): Promise<void> {
    const [row] = await withTenant(
      this.deps.sql,
      { tenantId },
      (tx) => tx<(LabRunRow & { hubId: string | null; userName: string })[]>`
      select r.*, d.hub_id, u.name as user_name from lab_runs r
      join users u on u.id = r.user_id
      left join collab_docs d on d.id = r.doc_id
      where r.id = ${runId}
    `,
    );
    if (!row) return;
    const run = toLabRun(row);
    await this.deps.hub
      .publish(topics.user(tenantId, row.userId), { kind: "lab.run", run })
      .catch(ignorePublishFailure);
    if (row.hubId)
      await this.deps.hub
        .publish(topics.hub(tenantId, row.hubId), { kind: "lab.run", run, by: row.userName })
        .catch(ignorePublishFailure);
  }
}
