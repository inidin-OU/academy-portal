import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { LAB_FILE_NAME, type LabLanguage, type LabTestResult } from "@academy/contracts";
import type { Sandbox, SandboxRequest, SandboxResult } from "../src/labs/sandbox.js";

/*
 * The API's tests run learners' code here, in a child process, as the API itself did before it handed
 * every run to a lab node (ADR 0497): the portal runs no code, its tests stand in for a node with this.
 * Strict isolation (a network namespace of its own, nobody) needs root: CI runs labs.test.ts again as root.
 */

export const OUTPUT_LIMIT = 64 * 1024;

/** File names a run may use: a project's names (in folders), no leading dot (the sandbox's own files), nothing a shell would read. */
export const RUN_FILE_NAME = LAB_FILE_NAME;
const RESERVED = new Set(["harness.py", "harness.js", "tests.py", "tests.js", "tmp"]);

/** Refuses names that could reach outside the run's folder, a shell, or the harness. */
export function checkRunFiles(req: SandboxRequest): void {
  for (const name of [...Object.keys(req.files ?? {}), ...(req.entry ? [req.entry] : [])]) {
    if (!RUN_FILE_NAME.test(name) || RESERVED.has(name) || RESERVED.has(name.split("/")[0]!))
      throw new Error(`unusable file name in a lab run: ${name}`);
  }
}
const NOBODY = 65534;

// The harness reports through file descriptor 3, a pipe owned by the runner, so
// what the learner's code prints cannot be mistaken for test results.
// Its first words there, before the learner's code is loaded: a run without them never got that far
// (the runtime did not start), which is the host's failure, not the code's (hostFailure).
export const HARNESS_STARTED = "started\n";

export const PY_HARNESS = String.raw`
import json, os, sys, traceback
sys.path.insert(0, os.getcwd())
report = os.fdopen(3, "w")
report.write("started\n")
report.flush()
results = []
try:
    import solution
except BaseException as e:
    report.write(json.dumps([{"name": "load solution", "passed": False, "message": "".join(traceback.format_exception_only(type(e), e)).strip()}]))
    report.close()
    sys.exit(1)
ns = {"__name__": "tests", "solution": solution}
exec(compile(open("tests.py").read(), "tests.py", "exec"), ns)
for name, fn in list(ns.items()):
    if not (name.startswith("test_") and callable(fn)):
        continue
    try:
        fn()
        results.append({"name": name, "passed": True, "message": ""})
    except AssertionError as e:
        results.append({"name": name, "passed": False, "message": str(e) or "assertion failed"})
    except BaseException as e:
        results.append({"name": name, "passed": False, "message": f"{type(e).__name__}: {e}"})
report.write(json.dumps(results))
report.close()
`;

export const JS_HARNESS = String.raw`
const fs = require("node:fs");
fs.writeSync(3, "started\n");
const tests = [];
globalThis.test = (name, fn) => tests.push({ name, fn });
globalThis.assert = require("node:assert/strict");
const done = (results, code = 0) => { fs.writeSync(3, JSON.stringify(results)); process.exitCode = code; };
let solution;
try {
  solution = require("./solution.js");
} catch (e) {
  done([{ name: "load solution", passed: false, message: String(e && e.message || e) }], 1);
  return;
}
globalThis.solution = solution;
require("./tests.js");
(async () => {
  const results = [];
  for (const t of tests) {
    try {
      await t.fn();
      results.push({ name: t.name, passed: true, message: "" });
    } catch (e) {
      results.push({ name: t.name, passed: false, message: String(e && e.message || e).slice(0, 2000) });
    }
  }
  done(results);
})();
`;

export function cap(chunks: Buffer[]): string {
  const all = Buffer.concat(chunks);
  return all.length > OUTPUT_LIMIT
    ? all.subarray(0, OUTPUT_LIMIT).toString("utf8") + "\n… output truncated"
    : all.toString("utf8");
}

/** Reads the harness's report (after HARNESS_STARTED); anything else (a crash, a limit) counts as one failed pseudo-test. */
export function parseReport(report: string, timedOut: boolean, timeoutMs: number): LabTestResult[] {
  try {
    return (
      JSON.parse(report.slice(report.startsWith(HARNESS_STARTED) ? HARNESS_STARTED.length : 0)) as LabTestResult[]
    ).map((t) => ({
      name: String(t.name).slice(0, 200),
      passed: t.passed === true,
      message: String(t.message ?? "").slice(0, 2000),
    }));
  } catch {
    return [
      {
        name: "run tests",
        passed: false,
        message: timedOut ? `timed out after ${timeoutMs} ms` : "the tests did not finish (crash or resource limit)",
      },
    ];
  }
}

/**
 * Why a run that ended was the host's failure rather than the code's, or undefined when the code had its
 * chance and the outcome is its own. Such a run is not graded: execute() throws, and the runner tries it
 * again (src/labs/runner.ts, up to three attempts), as for a spawn that fails.
 * - The time limit's kill is the limit's verdict, whatever else happened (a host that stalls counts against
 *   the code, as it always has).
 * - SIGKILL that the sandbox did not send: it sends one only when the limit ends the run, and none of the
 *   run's limits kill with it (CPU ends a run with SIGXCPU, file size with SIGXFSZ, memory with an error
 *   the code sees). On a host short of memory the kernel's OOM killer sends it.
 * - The harness never wrote HARNESS_STARTED: python or node did not get as far as the learner's code
 *   (prlimit could not start it, the runtime failed while starting on a loaded host).
 * Seen once, run 10486 on 28.11.2026: a right submission in the burst of labs.test.ts ended after 3.7 s
 * with no report on a host so loaded that the burst took 29 s instead of 1.5, and was graded failed.
 */
export function hostFailure(run: {
  harness: boolean;
  report: string;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  exitCode: number | null;
}): string | undefined {
  if (run.timedOut) return undefined;
  if (run.signal === "SIGKILL") return "the run was killed from outside the sandbox (SIGKILL)";
  if (run.harness && !run.report.startsWith(HARNESS_STARTED))
    return `the runtime did not start (exit code ${run.exitCode ?? "none"}${run.signal ? `, ${run.signal}` : ""})`;
  return undefined;
}

/**
 * Runs untrusted code in a child process (HLD §11.4, development and
 * single-node deployments): its own network namespace with no interfaces,
 * an unprivileged user, no new privileges, CPU/memory/process/file-size
 * limits, a wall-clock timeout that kills the whole process group, a fresh
 * read-only working directory, and an empty environment. Lab nodes run
 * containers under gVisor behind the same interface.
 */
export class ProcessSandbox implements Sandbox {
  /** `python`: the interpreter's command, python3 unless a test needs one that fails to start. */
  constructor(private readonly opts: { isolate?: boolean; python?: string } = {}) {}

  async languages(): Promise<LabLanguage[]> {
    return ["python", "javascript"];
  }

  async execute(req: SandboxRequest): Promise<SandboxResult> {
    if (req.language !== "python" && req.language !== "javascript")
      throw new Error(`the process sandbox cannot run ${req.language}`);
    // Isolating takes root, which only the lab agent has: the API runs as its own user (ADR 0265).
    if (this.opts.isolate !== false && process.getuid && process.getuid() !== 0) {
      throw new Error("the isolating sandbox needs root");
    }
    checkRunFiles(req);
    const dir = await mkdtemp(join(tmpdir(), "academy-lab-"));
    try {
      const py = req.language === "python";
      const ext = py ? "py" : "js";
      let entry = req.tests === undefined && req.entry ? req.entry : `solution.${ext}`;
      if (req.http) throw new Error("this sandbox has no web server");
      for (const [name, text] of Object.entries(req.files ?? {})) {
        await mkdir(dirname(join(dir, name)), { recursive: true });
        await writeFile(join(dir, name), text);
      }
      await writeFile(join(dir, entry), req.code);
      if (req.tests !== undefined) {
        await writeFile(join(dir, `tests.${ext}`), req.tests);
        await writeFile(join(dir, `harness.${ext}`), py ? PY_HARNESS : JS_HARNESS);
        entry = `harness.${ext}`;
      }
      // Code may write scratch files only here, within the file-size limit.
      await mkdir(join(dir, "tmp"));
      await chmod(join(dir, "tmp"), 0o777);
      await chmod(dir, 0o755);
      // Standard input from a file the code can't change: an empty one when nothing is given.
      await writeFile(join(dir, ".stdin"), req.stdin ?? "", { mode: 0o444 });

      const cpuSeconds = Math.ceil(req.timeoutMs / 1000) + 1;
      // V8 starts a worker thread per CPU core unless told otherwise; threads count against --nproc,
      // which holds for every process of the sandbox user on the host, so many cores and parallel runs
      // could leave node unable to start. Two are plenty for a lab.
      const runtime = py
        ? [this.opts.python ?? "python3", "-B", "-E", "-s", entry]
        : ["node", "--max-old-space-size=128", "--v8-pool-size=2", "--disallow-code-generation-from-strings", entry];
      const isolate = this.opts.isolate !== false;
      // The process limit counts every process and thread of the user: as the sandbox's own user it
      // stops fork bombs, but without isolation it would count the server's (and its tests') own
      // threads too, and node could not start.
      const limits = [
        "prlimit",
        `--as=${py ? 1 << 30 : 4 * 2 ** 30}`,
        `--cpu=${cpuSeconds}`,
        ...(isolate ? ["--nproc=512"] : []),
        `--fsize=${10 * 2 ** 20}`,
        "--nofile=64",
        "--",
      ];
      const argv = !isolate
        ? [...limits, ...runtime]
        : [
            "unshare",
            "--net",
            "--",
            "setpriv",
            `--reuid=${NOBODY}`,
            `--regid=${NOBODY}`,
            "--clear-groups",
            "--no-new-privs",
            "--",
            ...limits,
            ...runtime,
          ];

      const stdin = await open(join(dir, ".stdin"), "r");
      const started = Date.now();
      const child = spawn(argv[0]!, argv.slice(1), {
        cwd: dir,
        env: {
          PATH: "/usr/local/bin:/usr/bin:/bin",
          HOME: join(dir, "tmp"),
          TMPDIR: join(dir, "tmp"),
          PYTHONIOENCODING: "utf-8",
          LANG: "C.UTF-8",
        },
        stdio: [stdin.fd, "pipe", "pipe", "pipe"],
        detached: true,
      });
      // Heard before anything is awaited: a spawn that fails (EAGAIN on a loaded host, a missing binary)
      // reports on the next tick, and an 'error' nobody hears ends the whole process. Such a failure is the
      // sandbox's, not the code's: the run fails here and the runner tries it again (not graded as failed).
      let signal: NodeJS.Signals | null = null;
      const exited = new Promise<number | null>((resolve, reject) =>
        child.on("error", reject).on("close", (code, by) => {
          signal = by;
          resolve(code);
        }),
      );
      exited.catch(() => {});
      await stdin.close();
      const out: Buffer[] = [];
      const err: Buffer[] = [];
      const report: Buffer[] = [];
      let outBytes = 0;
      let errBytes = 0;
      child.stdout!.on("data", (b: Buffer) => outBytes <= OUTPUT_LIMIT && (out.push(b), (outBytes += b.length)));
      child.stderr!.on("data", (b: Buffer) => errBytes <= OUTPUT_LIMIT && (err.push(b), (errBytes += b.length)));
      (child.stdio[3] as NodeJS.ReadableStream).on("data", (b: Buffer) => report.push(b));

      let timedOut = false;
      const kill = () => {
        try {
          process.kill(-child.pid!, "SIGKILL");
        } catch {
          // Already gone.
        }
      };
      const timer = setTimeout(() => {
        timedOut = true;
        kill();
      }, req.timeoutMs);
      const exitCode = await exited.finally(() => clearTimeout(timer));
      kill(); // Anything the code left running in the background.
      const durationMs = Date.now() - started;

      const harness = req.tests !== undefined;
      const text = Buffer.concat(report).toString("utf8");
      const failure = hostFailure({ harness, report: text, signal, timedOut, exitCode });
      // What the run printed on its way out says what stopped it (python's "Fatal Python error: …").
      if (failure)
        throw new Error(`the sandbox failed: ${failure} after ${durationMs} ms; stderr: ${cap(err).slice(0, 500)}`);
      const tests = harness ? parseReport(text, timedOut, req.timeoutMs) : [];
      return { stdout: cap(out), stderr: cap(err), exitCode, timedOut, durationMs, tests };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
