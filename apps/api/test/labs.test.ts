import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { topics, type AuthResponse, type LabRun, type LabTestResult } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { LabRunner } from "../src/labs/runner.js";
import { loadConfig } from "../src/config.js";
import { withTenant } from "../src/db/client.js";
import * as catalog from "../src/modules/catalog/repo.js";
import { complete } from "../src/modules/learning/routes.js";
import type { Delivery } from "../src/realtime/hub.js";

// Strict isolation (network namespace, dropping to nobody) needs root; CI runs this file again as root
// (test/process-sandbox.ts chooses by it).
const isRoot = process.getuid?.() === 0;
const labs = (more: Partial<ReturnType<typeof loadConfig>["labs"]> = {}) => ({
  ...loadConfig().labs,
  workers: 0,
  maxActivePerUser: 3,
  externalLearners: "false" as const,
  ...more,
});

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ labs: labs() });
});
afterAll(() => ctx.close());

const call = (user: AuthResponse, method: "GET" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(user.token), ...(payload ? { payload } : {}) });

const PY_TESTS = `
def test_adds():
    assert solution.add(2, 3) == 5

def test_negative():
    assert solution.add(-1, -1) == -2, "negative numbers"

def test_strings():
    assert solution.add("a", "b") == "ab"
`;

// The time limit is wall-clock: a host that stalls counts against the code, however correct. These
// cases check grades and isolation, not the limit, so they give the largest a lab may have (LabContent
// allows 30 s): 3 s were too few on a loaded CI runner, and 10 s too
// (the first two Python runs printed nothing for 13 s, at their
// 10 s and 3 s limits, and a JavaScript run right after took 0.3 s). Normally a run takes 0.1-0.5 s.
// The limit itself is checked with a loop that never ends, whose verdict doesn't depend on load.
const GRADING_MS = 30_000;
const SPIN_MS = 1000;

async function courseWithLab(language: "python" | "javascript" = "python", tests = PY_TESTS, timeoutMs = GRADING_MS) {
  const owner = await signup(ctx.app);
  const learner = await addUser(ctx.app, owner, "student");
  const course = (await call(owner, "POST", "/v1/courses", { title: "Python basics", summary: "" })).json().course;
  const module = (await call(owner, "POST", `/v1/courses/${course.id}/modules`, { title: "Functions" })).json().module;
  const res = await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
    type: "lab",
    title: "Write add()",
    skillTags: ["python.functions"],
    content: {
      language,
      instructions: "Implement add(a, b).",
      starterCode: "def add(a, b):\n    pass\n",
      tests,
      timeoutMs,
    },
  });
  expect(res.statusCode, res.body).toBe(201);
  await call(owner, "POST", `/v1/courses/${course.id}/publish`);
  return { owner, learner, course, lab: res.json().learningObject };
}

/** Runs queued work until the given run is finished. */
async function finish(runId: string, user: AuthResponse): Promise<LabRun> {
  while (await ctx.services.labs.processNext());
  return (await call(user, "GET", `/v1/lab-runs/${runId}`)).json().run;
}

// The burst keeps the default limit: a run past it ends there, so a stalled host can't stretch the drain
// past one 5 s round per 16 runs (ten for the default 160).
const BURST_LIMIT_MS = 5000;
/** From the case's start, under its 180 s: room left to stop the pool and clean up. */
const BURST_DEADLINE_MS = 150_000;
const RIGHT_ADD = "def add(a, b):\n    return a + b\n";
const WRONG_ADD = "def add(a, b):\n    return a - b\n";

interface BurstRun {
  code: string;
  status: string;
  passed: boolean | null;
  timedOut: boolean | null;
  tests: LabTestResult[] | null;
  durationMs: number | null;
  totalMs: number | null;
  stderr: string | null;
  exitCode: number | null;
}

/** The burst's runs still queued or running, with what a stuck one would show. */
const unfinished = (sql: TestContext["services"]["sql"], tenantId: string) =>
  sql<{ status: string; attempts: number; ageMs: number }[]>`
    select status, attempts, extract(epoch from now() - coalesce(started_at, created_at))::float8 * 1000 as age_ms
    from lab_runs where tenant_id = ${tenantId} and status in ('queued', 'running')
  `;

/** Sorts the burst's runs: graded on their merits, stopped by the time limit, or neither (unexpected). */
function burstVerdicts(runs: BurstRun[]) {
  let passedRight = 0;
  let failedWrong = 0;
  let timeLimit = 0;
  const unexpected: BurstRun[] = [];
  for (const r of runs) {
    const failed = (r.tests ?? []).filter((t) => !t.passed);
    const wrong = r.code === WRONG_ADD;
    if (r.status !== "done") unexpected.push(r);
    // The limit's verdict: the run was stopped, and every test it failed failed for that reason.
    else if (r.timedOut && failed.length > 0 && failed.every((t) => t.message.startsWith("timed out after")))
      timeLimit++;
    else if (wrong && r.passed === false && failed.some((t) => t.name === "test_adds")) failedWrong++;
    else if (!wrong && r.passed === true) passedRight++;
    else unexpected.push(r);
  }
  return { passedRight, failedWrong, timeLimit, unexpected };
}

describe("labs", () => {
  it("keeps hidden tests from learners", async () => {
    const { learner, course } = await courseWithLab();
    const lo = (await call(learner, "GET", `/v1/courses/${course.id}`)).json().course.modules[0].learningObjects[0];
    expect(lo.content).toMatchObject({ language: "python", starterCode: "def add(a, b):\n    pass\n", testCount: 3 });
    expect(JSON.stringify(lo.content)).not.toContain("test_adds");
  });

  it("grades a submission with hidden tests, completes the lab and feeds mastery", async () => {
    const { learner, course, lab } = await courseWithLab();
    const inbox = topics.user(learner.user.tenantId, learner.user.id);
    const pushed: Delivery[] = [];
    const listener = (m: Delivery) => pushed.push(m);
    await ctx.services.hub.subscribe(inbox, listener);

    const partial = await call(learner, "POST", `/v1/learning-objects/${lab.id}/lab-runs`, {
      mode: "submit",
      code: "def add(a, b):\n    return a + b if isinstance(a, int) else None\n",
    });
    expect(partial.statusCode).toBe(202);
    expect(partial.json().run.status).toBe("queued");
    const graded = await finish(partial.json().run.id, learner);
    expect(graded).toMatchObject({ status: "done", passed: false });
    expect(graded.score).toBeCloseTo(2 / 3);
    expect(graded.tests.map((t) => [t.name, t.passed])).toEqual([
      ["test_adds", true],
      ["test_negative", true],
      ["test_strings", false],
    ]);

    const pass = await call(learner, "POST", `/v1/learning-objects/${lab.id}/lab-runs`, {
      mode: "submit",
      code: "def add(a, b):\n    print('adding')\n    return a + b\n",
    });
    const done = await finish(pass.json().run.id, learner);
    expect(done).toMatchObject({ status: "done", passed: true, score: 1 });
    expect(done.stdout).toContain("adding");

    const progress = (await call(learner, "GET", `/v1/courses/${course.id}/progress`)).json().progress;
    expect(progress.completedLearningObjectIds).toContain(lab.id);
    const events = await ctx.services.sql<{ data: { kind: string; passed: boolean } }[]>`
      select payload->'data' as data from outbox
      where type = 'assessment.scored' and payload->'data'->>'learningObjectId' = ${lab.id} order by seq
    `;
    expect(events.map((e) => [e.data.kind, e.data.passed])).toEqual([
      ["lab", false],
      ["lab", true],
    ]);
    await expect
      .poll(() => pushed.filter((m) => m.op === "message" && (m.data as { kind: string }).kind === "lab.run").length)
      .toBe(2);
    await ctx.services.hub.unsubscribe(inbox, listener);
  });

  it("completes a lab once when one learner's passing grades overlap, without a deadlock", async () => {
    // What a class's burst does to one learner: passing grades whose transactions overlap, some begun
    // before the first completion committed and some after. Each holds its locks a little before it
    // commits, as a grading transaction does, so the overlaps happen on every run.
    const { learner, lab } = await courseWithLab();
    const { sql } = ctx.services;
    const { tenantId, id: userId, name, email, roles } = learner.user;
    const claims = { sub: userId, tid: tenantId, name, email, roles };
    const lo = await withTenant(sql, { tenantId }, (tx) => catalog.learningObjectContext(tx, lab.id));
    if (!lo) throw new Error("the lab has no course");
    const outcomes = await Promise.allSettled(
      Array.from({ length: 8 }, async (_, i) => {
        await new Promise((r) => setTimeout(r, i * 30));
        await withTenant(sql, { tenantId }, async (tx) => {
          await complete(tx, claims, lo);
          await tx`select pg_sleep(0.1)`;
        });
      }),
    );
    expect(outcomes.flatMap((o) => (o.status === "rejected" ? [String(o.reason)] : []))).toEqual([]);
    const completed = await sql`
      select 1 from outbox where type = 'lo.completed'
        and payload->'data'->>'learningObjectId' = ${lab.id} and payload->'data'->>'userId' = ${userId}
    `;
    expect(completed.length, "lo.completed events").toBe(1);
  });

  it.skipIf(!isRoot)("isolates code: no network, limited time, no access to the server's environment", async () => {
    const { learner, lab } = await courseWithLab();
    const code = [
      "import os, socket",
      "print('env', sorted(k for k in os.environ if 'SECRET' in k or 'DATABASE' in k))",
      "print('uid', os.getuid())",
      "try:",
      "    socket.create_connection(('127.0.0.1', 5432), timeout=1)",
      "    print('net open')",
      "except OSError as e:",
      "    print('net blocked')",
      "try:",
      "    open('/etc/shadow').read()",
      "    print('shadow readable')",
      "except OSError:",
      "    print('shadow denied')",
    ].join("\n");
    const run = (await call(learner, "POST", `/v1/learning-objects/${lab.id}/lab-runs`, { mode: "run", code })).json()
      .run;
    const done = await finish(run.id, learner);
    expect(done.stdout).toContain("env []");
    expect(done.stdout).toContain("uid 65534");
    expect(done.stdout).toContain("net blocked");
    expect(done.stdout).toContain("shadow denied");
    expect(done).toMatchObject({ passed: null, score: null, tests: [] });

    // A lab of its own with a short limit: the loop never ends, so it times out whatever the load.
    const short = await courseWithLab("python", PY_TESTS, SPIN_MS);
    const spin = (
      await call(short.learner, "POST", `/v1/learning-objects/${short.lab.id}/lab-runs`, {
        mode: "submit",
        code: "while True:\n    pass\n",
      })
    ).json().run;
    const timedOut = await finish(spin.id, short.learner);
    expect(timedOut).toMatchObject({ timedOut: true, passed: false, score: 0 });
  });

  it("grades JavaScript labs", async () => {
    const { learner, lab } = await courseWithLab(
      "javascript",
      `test("adds", () => assert.equal(solution.add(2, 3), 5));\ntest("is pure", () => assert.equal(solution.add(1, 1), 2));`,
    );
    const run = (
      await call(learner, "POST", `/v1/learning-objects/${lab.id}/lab-runs`, {
        mode: "submit",
        code: "module.exports = { add: (a, b) => a + b };",
      })
    ).json().run;
    const done = await finish(run.id, learner);
    // On failure, what node said: a crash at start shows only here.
    expect(
      done,
      JSON.stringify({ stderr: done.stderr, stdout: done.stdout, tests: done.tests, exitCode: done.exitCode }),
    ).toMatchObject({ passed: true, score: 1, language: "javascript" });
  });

  it("limits runs in flight per user and keeps runs private", async () => {
    const { owner, learner, lab } = await courseWithLab();
    for (let i = 0; i < 3; i++) {
      expect(
        (await call(learner, "POST", `/v1/learning-objects/${lab.id}/lab-runs`, { code: "print(1)" })).statusCode,
      ).toBe(202);
    }
    const fourth = await call(learner, "POST", `/v1/learning-objects/${lab.id}/lab-runs`, { code: "print(1)" });
    expect(fourth.statusCode).toBe(429);
    const [mine] = (await call(learner, "GET", `/v1/learning-objects/${lab.id}/lab-runs`)).json().runs;
    expect((await call(owner, "GET", `/v1/lab-runs/${mine.id}`)).statusCode).toBe(404);
    while (await ctx.services.labs.processNext());
    expect(
      (await call(learner, "POST", `/v1/learning-objects/${lab.id}/lab-runs`, { code: "print(1)" })).statusCode,
    ).toBe(202);
    while (await ctx.services.labs.processNext());
  });

  it("runs a hub's shared code doc for every member to see", async () => {
    const owner = await signup(ctx.app);
    const mate = await addUser(ctx.app, owner, "student");
    const hub = (await call(owner, "POST", "/v1/hubs", { name: "Pairing" })).json().hub;
    await call(owner, "POST", `/v1/hubs/${hub.id}/members`, { email: mate.user.email, role: "editor" });
    const doc = (
      await call(owner, "POST", `/v1/hubs/${hub.id}/docs`, { kind: "code", title: "scratch.py", language: "python" })
    ).json().doc;
    const topic = topics.hub(owner.user.tenantId, hub.id);
    const seen: Delivery[] = [];
    const listener = (m: Delivery) => seen.push(m);
    await ctx.services.hub.subscribe(topic, listener);
    const run = (
      await call(owner, "POST", `/v1/collab-docs/${doc.id}/runs`, { code: "print(6 * 7)", language: "python" })
    ).json().run;
    while (await ctx.services.labs.processNext());
    await expect
      .poll(() => seen.some((m) => m.op === "message" && (m.data as { run?: LabRun }).run?.stdout === "42\n"))
      .toBe(true);
    expect((await call(mate, "GET", `/v1/lab-runs/${run.id}`)).json().run.stdout).toBe("42\n");
    await ctx.services.hub.unsubscribe(topic, listener);
  });

  // 160 by default, ten per sandbox: the pool fills ten times over and its workers race for every claim.
  // The 1,000 of ADR 0006, and the 300 after them, loaded the CI host every portal run shares: 300 took
  // 6-17 s there when green, 21-34 s on a loaded host, once more than the case's 180 s, and starved other
  // files' cases meanwhile. LAB_LOAD_SUBMISSIONS=1000 runs the full load.
  it("drains a burst of concurrent submissions through the sandbox pool", async () => {
    const deadline = performance.now() + BURST_DEADLINE_MS;
    const big = await createTestApp({
      logLevel: "error",
      labs: labs({ maxActivePerUser: 1000, dailyRunsPerUser: 100_000 }),
    });
    const errors: string[] = [];
    const runner = new LabRunner({
      sql: big.services.sql,
      sandbox: big.services.sandbox,
      hub: big.services.hub,
      log: { error: (obj, msg) => errors.push(`${msg}: ${String((obj as { err?: unknown }).err)}`) },
      pollMs: 20,
      policy: { externalLearners: "false" },
    });
    let tenantId: string | undefined;
    try {
      const owner = await signup(big.app);
      tenantId = owner.user.tenantId;
      const course = (
        await big.app.inject({
          method: "POST",
          url: "/v1/courses",
          headers: bearer(owner.token),
          payload: { title: "Load", summary: "" },
        })
      ).json().course;
      const module = (
        await big.app.inject({
          method: "POST",
          url: `/v1/courses/${course.id}/modules`,
          headers: bearer(owner.token),
          payload: { title: "M" },
        })
      ).json().module;
      const lab = (
        await big.app.inject({
          method: "POST",
          url: `/v1/modules/${module.id}/learning-objects`,
          headers: bearer(owner.token),
          payload: {
            type: "lab",
            title: "add",
            content: { language: "python", tests: PY_TESTS, timeoutMs: BURST_LIMIT_MS },
          },
        })
      ).json().learningObject;
      await big.app.inject({ method: "POST", url: `/v1/courses/${course.id}/publish`, headers: bearer(owner.token) });
      const learners = await Promise.all(Array.from({ length: 20 }, () => addUser(big.app, owner, "student")));

      const N = Math.max(10, Math.round(Number(process.env.LAB_LOAD_SUBMISSIONS) || 160));
      const submitStarted = performance.now();
      const accepted = await Promise.all(
        Array.from({ length: N }, (_, i) =>
          big.app.inject({
            method: "POST",
            url: `/v1/learning-objects/${lab.id}/lab-runs`,
            headers: bearer(learners[i % learners.length]!.token),
            // Every tenth submission is wrong, so grading is checked, not just execution.
            payload: {
              mode: "submit",
              code: i % 10 === 0 ? WRONG_ADD : RIGHT_ADD,
            },
          }),
        ),
      );
      const submitMs = performance.now() - submitStarted;
      const rejected = accepted.filter((r) => r.statusCode !== 202);
      expect(
        rejected.map((r) => ({ status: r.statusCode, body: r.body })).slice(0, 5),
        `${rejected.length} of ${N} submissions rejected`,
      ).toEqual([]);

      const POOL = 16;
      const started = performance.now();
      runner.start(POOL);
      // Its own deadline, under the case's: on a host that stalls the case fails here and says which runs
      // were left, instead of running out of time with the pool still working. Before, the pool then took
      // the next case's run, which so failed too (run 10208).
      let left = await unfinished(big.services.sql, tenantId);
      while (left.length > 0 && performance.now() < deadline) {
        await new Promise((r) => setTimeout(r, 100));
        left = await unfinished(big.services.sql, tenantId);
      }
      const drainMs = performance.now() - started;
      expect(
        left.slice(0, 5),
        `${left.length} of ${N} runs left after ${Math.round(drainMs)} ms; ${errors.slice(0, 5).join(" | ")}`,
      ).toEqual([]);

      const runs = await big.services.sql<BurstRun[]>`
        select code, status, passed, (result->>'timedOut')::boolean as timed_out, result->'tests' as tests,
               (result->>'durationMs')::int as duration_ms, left(result->>'stderr', 500) as stderr, (result->>'exitCode')::int as exit_code, extract(epoch from finished_at - created_at)::float8 * 1000 as total_ms
        from lab_runs where tenant_id = ${tenantId}
      `;
      const v = burstVerdicts(runs);
      const slowest = (key: "durationMs" | "totalMs") => Math.round(Math.max(...runs.map((r) => r[key] ?? 0)));
      console.log(
        `${N} submissions accepted in ${Math.round(submitMs)} ms; drained by ${POOL} sandboxes in ${Math.round(drainMs)} ms ` +
          `(${Math.round((N / drainMs) * 1000)} runs/s); slowest run ${slowest("durationMs")} ms in its sandbox, ` +
          `${slowest("totalMs")} ms from submit to result; ${v.timeLimit} stopped by their ${BURST_LIMIT_MS} ms limit; ` +
          `${errors.length} sandbox failures tried again`,
      );
      expect(runs.length).toBe(N);
      // Every run graded as its code deserves. A run the time limit stopped (a loaded host stalls the code
      // it runs, and the limit is wall-clock) is the limit's verdict, accepted with that reason only.
      expect(
        v.unexpected.slice(0, 5),
        `${v.unexpected.length} runs graded unexpectedly; ${errors.slice(0, 5).join(" | ")}`,
      ).toEqual([]);
      // A deadlock is a failure even when the run's retry graded it after all. A sandbox that failed (the
      // host killed the run, or its runtime did not start: test/process-sandbox.ts hostFailure) is not: the
      // runner tried the run again, and it is graded above like every other.
      expect(errors.filter((e) => e.includes("deadlock"))).toEqual([]);
      // And grading was really checked: right and wrong code each graded on its merits.
      expect(v.passedRight, "right submissions that passed").toBeGreaterThan(0);
      expect(v.failedWrong, "wrong submissions that failed their tests").toBeGreaterThan(0);
    } finally {
      // Left running, the pool would take the next cases' runs: stop it, and end what it left.
      await Promise.race([runner.stop(), new Promise((r) => setTimeout(r, 10_000))]);
      if (tenantId) {
        await big.services.sql`
          update lab_runs set status = 'error', lease_until = null, finished_at = now()
          where tenant_id = ${tenantId} and status in ('queued', 'running')
        `;
        // Its events would otherwise wait in the shared outbox and slow the next file's relay.
        await big.services
          .sql`update outbox set published_at = now() where tenant_id = ${tenantId} and published_at is null`;
      }
      await big.close();
    }
  }, 180_000);
});

async function courseWithContent(content: Record<string, unknown>) {
  const owner = await signup(ctx.app);
  const learner = await addUser(ctx.app, owner, "student");
  const course = (await call(owner, "POST", "/v1/courses", { title: "Code", summary: "" })).json().course;
  const module = (await call(owner, "POST", `/v1/courses/${course.id}/modules`, { title: "Input and output" })).json()
    .module;
  const res = await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
    type: "lab",
    title: "Echo",
    content,
  });
  await call(owner, "POST", `/v1/courses/${course.id}/publish`);
  return { owner, learner, course, res, lab: res.json().learningObject };
}

const IO_TESTS = [
  { name: "greets Ada", stdin: "Ada\n", expected: "Hello, Ada!" },
  { name: "greets Linus", stdin: "Linus\n", expected: "Hello, Linus!\n" },
];

describe("labs with input/output tests and more languages", () => {
  it("grades input/output tests outside the sandbox and hides them from learners", async () => {
    const { learner, course, lab } = await courseWithContent({
      language: "python",
      ioTests: IO_TESTS,
      timeoutMs: GRADING_MS,
    });
    const lo = (await call(learner, "GET", `/v1/courses/${course.id}`)).json().course.modules[0].learningObjects[0];
    expect(lo.content).toMatchObject({ language: "python", testCount: 2 });
    expect(JSON.stringify(lo.content)).not.toContain("Linus");

    const wrong = (
      await call(learner, "POST", `/v1/learning-objects/${lab.id}/lab-runs`, {
        mode: "submit",
        code: "print('Hello, Ada!')",
      })
    ).json().run;
    const failed = await finish(wrong.id, learner);
    expect(failed).toMatchObject({ status: "done", passed: false, score: 0.5 });
    expect(failed.tests.map((t) => [t.name, t.passed])).toEqual([
      ["greets Ada", true],
      ["greets Linus", false],
    ]);

    // Windows line endings and trailing spaces don't count.
    const right = (
      await call(learner, "POST", `/v1/learning-objects/${lab.id}/lab-runs`, {
        mode: "submit",
        code: "import sys\nname = input()\nsys.stdout.write(f'Hello, {name}!  ' + chr(13) + chr(10))",
      })
    ).json().run;
    expect(await finish(right.id, learner)).toMatchObject({ passed: true, score: 1 });
    const progress = (await call(learner, "GET", `/v1/courses/${course.id}/progress`)).json().progress;
    expect(progress.completedLearningObjectIds).toContain(lab.id);
  });

  it("gives a free run the input the learner typed", async () => {
    const { learner, lab } = await courseWithContent({ language: "python", ioTests: IO_TESTS });
    const run = (
      await call(learner, "POST", `/v1/learning-objects/${lab.id}/lab-runs`, {
        code: "print(input()[::-1])",
        stdin: "abc\n",
      })
    ).json().run;
    expect(await finish(run.id, learner)).toMatchObject({ stdout: "cba\n", passed: null });
  });

  it("keeps unit tests to Python and JavaScript", async () => {
    const { res } = await courseWithContent({ language: "go", tests: "func TestX() {}", ioTests: IO_TESTS });
    expect(res.statusCode).toBe(400);
  });

  it("says which languages this server runs and refuses the others", async () => {
    const { learner, lab, res } = await courseWithContent({
      language: "go",
      starterCode: "package main\n",
      ioTests: IO_TESTS,
    });
    expect(res.statusCode, res.body).toBe(201);
    expect((await call(learner, "GET", "/v1/labs/runtime")).json()).toEqual({
      languages: ["python", "javascript"],
      externalLearners: false,
    });
    const run = await call(learner, "POST", `/v1/learning-objects/${lab.id}/lab-runs`, {
      code: "package main\nfunc main() {}\n",
    });
    expect(run.statusCode).toBe(400);
    expect(run.json().error).toBe("lab_language_unavailable");
  });

  it("doesn't run code for free learners while code runs on the platform's server", async () => {
    const owner = await signup(ctx.app);
    const hub = (await call(owner, "POST", "/v1/hubs", { name: "Outside" })).json().hub;
    const doc = (
      await call(owner, "POST", `/v1/hubs/${hub.id}/docs`, { kind: "code", title: "a.py", language: "python" })
    ).json().doc;
    await ctx.services.sql`update users set external = true where id = ${owner.user.id}`;
    const run = await call(owner, "POST", `/v1/collab-docs/${doc.id}/runs`, { code: "print(1)", language: "python" });
    expect(run.statusCode).toBe(403);
    expect(run.json().error).toBe("lab_external_learners");
  });

  it("limits the runs a person may start in a day", async () => {
    const small = await createTestApp({ labs: labs({ dailyRunsPerUser: 2 }) });
    try {
      const owner = await signup(small.app);
      const post = (url: string, payload: object) =>
        small.app.inject({ method: "POST", url, headers: bearer(owner.token), payload });
      const hub = (await post("/v1/hubs", { name: "Daily" })).json().hub;
      const doc = (await post(`/v1/hubs/${hub.id}/docs`, { kind: "code", title: "a.py", language: "python" })).json()
        .doc;
      expect((await post(`/v1/collab-docs/${doc.id}/runs`, { code: "print(1)", language: "python" })).statusCode).toBe(
        202,
      );
      while (await small.services.labs.processNext());
      expect((await post(`/v1/collab-docs/${doc.id}/runs`, { code: "print(2)", language: "python" })).statusCode).toBe(
        202,
      );
      while (await small.services.labs.processNext());
      const third = await post(`/v1/collab-docs/${doc.id}/runs`, { code: "print(3)", language: "python" });
      expect(third.statusCode).toBe(429);
      expect(third.json().error).toBe("lab_daily_limit");
    } finally {
      await small.close();
    }
  });
});
