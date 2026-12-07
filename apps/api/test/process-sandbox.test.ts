import { mkdtemp, readFile, rm, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HARNESS_STARTED, ProcessSandbox, hostFailure, parseReport } from "./process-sandbox.js";

// The process sandbox stands in for a lab node in the API's tests. A run that the host ends (the OOM killer,
// a runtime that could not start on a loaded host) is the sandbox's failure, tried again by the runner, not
// a grade for the code: the burst of labs.test.ts once graded a right submission failed so (run 10486).
const ended = { harness: true, report: `${HARNESS_STARTED}[]`, signal: null, timedOut: false, exitCode: 0 };

describe("the process sandbox", () => {
  it("tells the host's failures from the code's", () => {
    expect(hostFailure(ended)).toBeUndefined();
    // The code crashed or hit a limit after the harness began: its own outcome.
    expect(hostFailure({ ...ended, report: HARNESS_STARTED, exitCode: 3 })).toBeUndefined();
    expect(hostFailure({ ...ended, report: HARNESS_STARTED, exitCode: null, signal: "SIGXCPU" })).toBeUndefined();
    expect(hostFailure({ ...ended, report: HARNESS_STARTED, exitCode: null, signal: "SIGSEGV" })).toBeUndefined();
    // The time limit's kill is the limit's verdict, also before the runtime started.
    expect(hostFailure({ ...ended, report: "", exitCode: null, signal: "SIGKILL", timedOut: true })).toBeUndefined();
    // Killed, but not by the sandbox: it kills only when the limit ends a run.
    expect(hostFailure({ ...ended, report: HARNESS_STARTED, exitCode: null, signal: "SIGKILL" })).toMatch(/killed/);
    expect(hostFailure({ ...ended, harness: false, report: "", exitCode: null, signal: "SIGKILL" })).toMatch(/killed/);
    // The harness never began: python or node did not start.
    expect(hostFailure({ ...ended, report: "", exitCode: 1 })).toMatch(/did not start \(exit code 1\)/);
    // A run without tests has no harness to begin: its exit is the code's.
    expect(hostFailure({ ...ended, harness: false, report: "", exitCode: 1 })).toBeUndefined();
  });

  it("reads the report after the harness's first words", () => {
    const report = `${HARNESS_STARTED}[{"name":"test_adds","passed":true,"message":""}]`;
    expect(parseReport(report, false, 1000)).toEqual([{ name: "test_adds", passed: true, message: "" }]);
    expect(parseReport(HARNESS_STARTED, false, 1000)).toEqual([
      { name: "run tests", passed: false, message: "the tests did not finish (crash or resource limit)" },
    ]);
    expect(parseReport(HARNESS_STARTED, true, 1000)[0]!.message).toBe("timed out after 1000 ms");
  });

  // Real runs: prlimit and python3 are Linux's (CI); without isolation, so also as the runner's own user.
  describe.skipIf(process.platform !== "linux")("on Linux", () => {
    const sandbox = new ProcessSandbox({ isolate: false });
    const tests = "def test_adds():\n    assert solution.add(2, 3) == 5\n";
    const add = "def add(a, b):\n    return a + b\n";

    it("grades a run, and a crash of the code as the code's failure", async () => {
      const right = await sandbox.execute({ language: "python", code: add, tests, timeoutMs: 30_000 });
      expect(right.tests).toEqual([{ name: "test_adds", passed: true, message: "" }]);
      const crash = await sandbox.execute({
        language: "python",
        code: "import os\nos._exit(3)\n",
        tests,
        timeoutMs: 30_000,
      });
      expect(crash).toMatchObject({ exitCode: 3, timedOut: false });
      expect(crash.tests).toEqual([
        { name: "run tests", passed: false, message: "the tests did not finish (crash or resource limit)" },
      ]);
    });

    it("fails, not grades, a run the host kills", async () => {
      const dir = await mkdtemp(join(tmpdir(), "academy-sandbox-kill-"));
      try {
        await chmod(dir, 0o777);
        const pidFile = join(dir, "pid");
        // Loaded by the harness, after its first words: the run says who it is, then waits to be killed.
        const code = `import os, time\nopen(${JSON.stringify(pidFile)}, "w").write(str(os.getpid()))\ntime.sleep(25)\n`;
        const run = sandbox.execute({ language: "python", code, tests, timeoutMs: 30_000 });
        run.catch(() => {});
        let pid = "";
        await expect
          .poll(async () => (pid = await readFile(pidFile, "utf8").catch(() => "")), { timeout: 20_000, interval: 50 })
          .not.toBe("");
        // What the OOM killer does.
        process.kill(Number(pid), "SIGKILL");
        await expect(run).rejects.toThrow(/the sandbox failed: the run was killed from outside the sandbox/);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });

    it("fails, not grades, a run whose runtime does not start", async () => {
      // An interpreter that ends at once, as python3 does when it cannot start.
      const broken = new ProcessSandbox({ isolate: false, python: "false" });
      await expect(broken.execute({ language: "python", code: add, tests, timeoutMs: 30_000 })).rejects.toThrow(
        /the sandbox failed: the runtime did not start \(exit code 1\)/,
      );
    });
  });
});
