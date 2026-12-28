// A lab milestone's tests: run against the person's work in the lab, by HTTP or by input and output.
import { request } from "node:http";
import type { Duplex } from "node:stream";
import type { KitTest, KitTestAdapter, LabHttpRequest, LabCheckResult } from "@academy/contracts";
import type { ExecResult } from "./session-host.js";
import { workplaceTest } from "./workplace-checks.js";
import type { ChecksRead } from "./workplace-history.js";
import { debugIgnored } from "../logging/ignored.js";

/**
 * The test adapters of lab sessions (ADR 0190). A milestone's tests run in the project's running
 * session, through what any session can do: a command (exec), a connection to a port (tunnel) and
 * the project's files. io: the run action with input; http: requests to the session's web server;
 * unit: the project's own tests with a JUnit report; static: its files; workplace: the workplace lab's
 * scenario checks (ADR 0554, workplace-checks.ts). Browser tests are not among them yet.
 */

export interface CheckTarget {
  /** A command line for sh: the environment's actions and the adapters' own commands. */
  exec(command: string, timeoutMs: number): Promise<ExecResult>;
  /** A program with its arguments, no shell in between (ADR 0558): for anything that carries data. */
  execArgv(argv: readonly string[], timeoutMs: number): Promise<ExecResult>;
  tunnel(port: number): Promise<Duplex>;
  files(): Promise<Record<string, string>>;
  actions: Record<string, string>;
  /** The web server's port, when the environment has a preview. */
  webPort: number | null;
  language: string;
  /** What a workplace test read, for the learner's check history (ADR 0557). */
  onWorkplace?: (read: ChecksRead) => void;
}

const RUN_TIMEOUT_MS = 60_000;
const UNIT_TIMEOUT_MS = 5 * 60_000;
const OUTPUT_SHOWN = 4000;
const SERVER_WAIT_MS = 15_000;
const JUNIT = "/workspace/.data/academy-junit.xml";

const shown = (s: string) => (s.length > OUTPUT_SHOWN ? `${s.slice(0, OUTPUT_SHOWN)}\n…` : s);
/** A value safe inside single quotes of sh. */
const quoted = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

export const adapterOf = (test: KitTest): KitTestAdapter => test.adapter ?? (test.http ? "http" : "io");

/** What must be there and what must not, in what the test saw. */
function expectText(test: KitTest, text: string): string | null {
  const missing = test.expect.contains.find((c) => !text.includes(c));
  if (missing) return `missing: ${missing}`;
  const present = test.expect.excludes.find((e) => text.includes(e));
  if (present) return `should not contain: ${present}`;
  return null;
}

async function io(target: CheckTarget, test: KitTest): Promise<Omit<LabCheckResult, "key" | "title" | "adapter">> {
  const run = target.actions.run;
  if (!run) return { passed: false, detail: "this environment has no run action", output: "" };
  const input = Buffer.from(test.stdin ?? "").toString("base64");
  const r = await target.exec(`printf %s ${quoted(input)} | base64 -d | (${run})`, RUN_TIMEOUT_MS);
  const output = `${r.stdout}${r.stderr}`;
  if (r.timedOut) return { passed: false, detail: "the program did not finish within a minute", output: shown(output) };
  const detail = expectText(test, r.stdout);
  return { passed: !detail, detail, output: shown(output) };
}

/** One request to the session's web server over a tunnel, with the cookies so far. */
function httpRequest(
  target: CheckTarget,
  port: number,
  req: LabHttpRequest,
  cookies: Map<string, string>,
): Promise<{ status: number; body: string }> {
  return new Promise((done, failed) => {
    const form = req.method === "POST" && req.form ? new URLSearchParams(req.form).toString() : null;
    const headers: Record<string, string> = { host: "localhost" };
    if (cookies.size) headers.cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    if (form !== null) {
      headers["content-type"] = "application/x-www-form-urlencoded";
      headers["content-length"] = String(Buffer.byteLength(form));
    }
    void target.tunnel(port).then((socket) => {
      const r = request(
        {
          method: req.method,
          path: req.path,
          headers,
          createConnection: () => socket as never,
          timeout: RUN_TIMEOUT_MS,
        },
        (res) => {
          for (const c of res.headers["set-cookie"] ?? []) {
            const [pair] = c.split(";");
            const i = pair!.indexOf("=");
            if (i > 0) cookies.set(pair!.slice(0, i).trim(), pair!.slice(i + 1).trim());
          }
          const chunks: Buffer[] = [];
          res.on("data", (b: Buffer) => chunks.push(b));
          res.on("end", () => done({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
          res.on("error", failed);
        },
      );
      r.on("error", failed);
      r.on("timeout", () => r.destroy(new Error("the web server did not answer")));
      r.end(form ?? undefined);
    }, failed);
  });
}

/** Whether something answers HTTP on the port. */
async function answers(target: CheckTarget, port: number): Promise<boolean> {
  try {
    await httpRequest(target, port, { method: "GET", path: "/" }, new Map());
    return true;
  } catch {
    return false;
  }
}

/** The session's web server for the http tests: the one running, or the start action in the background until the checks are done. */
async function webServer(target: CheckTarget): Promise<{ port: number; stop: () => Promise<void> } | string> {
  const port = target.webPort;
  if (!port) return "this environment has no web server";
  if (await answers(target, port)) return { port, stop: async () => {} };
  const start = target.actions.start;
  if (!start) return "this environment has no start action";
  await target.exec(
    `setsid sh -c ${quoted(start)} > /workspace/.data/academy-check-server.log 2>&1 < /dev/null & echo $! > /workspace/.data/academy-check-server.pid`,
    10_000,
  );
  const until = Date.now() + SERVER_WAIT_MS;
  while (Date.now() < until) {
    if (await answers(target, port)) {
      return {
        port,
        stop: async () =>
          void (await target.exec(
            "kill -- -$(cat /workspace/.data/academy-check-server.pid) 2>/dev/null; rm -f /workspace/.data/academy-check-server.pid",
            10_000,
          )),
      };
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  const log = await target.exec("tail -c 2000 /workspace/.data/academy-check-server.log 2>/dev/null", 10_000);
  return `the web server did not start: ${log.stdout.trim().slice(-300)}`;
}

async function http(
  target: CheckTarget,
  test: KitTest,
  server: { port: number } | string,
): Promise<Omit<LabCheckResult, "key" | "title" | "adapter">> {
  if (typeof server === "string") return { passed: false, detail: server, output: "" };
  const cookies = new Map<string, string>();
  let last = { status: 0, body: "" };
  const lines: string[] = [];
  for (const req of test.http ?? [{ method: "GET" as const, path: "/" }]) {
    try {
      last = await httpRequest(target, server.port, req, cookies);
    } catch (err) {
      return {
        passed: false,
        detail: `${req.method} ${req.path}: ${err instanceof Error ? err.message : String(err)}`,
        output: lines.join("\n"),
      };
    }
    lines.push(`${req.method} ${req.path} → ${last.status}`);
  }
  const output = shown(`${lines.join("\n")}\n\n${last.body}`);
  if (test.expect.status !== undefined && last.status !== test.expect.status)
    return { passed: false, detail: `status ${last.status}, expected ${test.expect.status}`, output };
  const detail = expectText(test, last.body);
  return { passed: !detail, detail, output };
}

/** The test command with a JUnit report, by language; null where the lab has none yet. */
function unitCommand(language: string): string | null {
  if (language === "php")
    return `rm -f ${JUNIT}; if [ -x vendor/bin/phpunit ]; then vendor/bin/phpunit --log-junit ${JUNIT}; else phpunit --log-junit ${JUNIT}; fi`;
  if (language === "python") return `rm -f ${JUNIT}; python3 -m pytest -q --junitxml=${JUNIT}`;
  return null;
}

/** The test cases of a JUnit report: name, class, and whether each passed. */
export function junitCases(xml: string): { name: string; className: string; passed: boolean }[] {
  const cases: { name: string; className: string; passed: boolean }[] = [];
  const attr = (tag: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1] ?? "";
  const re = /<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const inner = m[3] ?? "";
    cases.push({
      name: attr(m[1]!, "name"),
      className: attr(m[1]!, "class") || attr(m[1]!, "classname"),
      passed: !/<(failure|error|skipped)\b/.test(inner),
    });
  }
  return cases;
}

async function unit(target: CheckTarget, test: KitTest): Promise<Omit<LabCheckResult, "key" | "title" | "adapter">> {
  const command = unitCommand(target.language);
  if (!command) return { passed: false, detail: `unit tests aren't available for ${target.language} yet`, output: "" };
  const r = await target.exec(command, UNIT_TIMEOUT_MS);
  const report = await target.exec(`cat ${JUNIT} 2>/dev/null`, 10_000);
  const output = shown(`${r.stdout}${r.stderr}`);
  const cases = junitCases(report.stdout);
  if (!cases.length)
    return {
      passed: false,
      detail: r.timedOut ? "the tests did not finish within five minutes" : "no tests ran",
      output,
    };
  const passing = cases.filter((c) => c.passed);
  const names = new Set(
    passing.flatMap((c) => [c.name, `${c.className}::${c.name}`, `${c.className.split(/[\\.]/).pop()}::${c.name}`]),
  );
  const missing = (test.expect.passed ?? []).filter((n) => !names.has(n));
  if (missing.length) return { passed: false, detail: `not passing: ${missing.slice(0, 5).join(", ")}`, output };
  if (test.expect.minPassed !== undefined && passing.length < test.expect.minPassed)
    return { passed: false, detail: `${passing.length} of at least ${test.expect.minPassed} tests pass`, output };
  // Without a list or a count, all of them pass.
  if (!test.expect.passed && test.expect.minPassed === undefined && passing.length < cases.length) {
    return {
      passed: false,
      detail: `failing: ${cases
        .filter((c) => !c.passed)
        .slice(0, 5)
        .map((c) => c.name)
        .join(", ")}`,
      output,
    };
  }
  const detail = expectText(test, `${r.stdout}${r.stderr}`);
  return { passed: !detail, detail, output };
}

/**
 * The syntax check of a file's language, where there is one: the file's name as an argument of its own (ADR 0558),
 * after ./ so that no name reads as an option.
 */
const lintOf = (path: string): string[] | null =>
  path.endsWith(".php")
    ? ["php", "-l", `./${path}`]
    : path.endsWith(".py")
      ? ["python3", "-m", "py_compile", `./${path}`]
      : null;

async function staticCheck(
  target: CheckTarget,
  test: KitTest,
): Promise<Omit<LabCheckResult, "key" | "title" | "adapter">> {
  const files = await target.files();
  const lines: string[] = [];
  for (const f of test.files ?? []) {
    const text = files[f.path];
    if (text === undefined) return { passed: false, detail: `missing file: ${f.path}`, output: lines.join("\n") };
    const missing = f.contains.find((c) => !text.includes(c));
    if (missing) return { passed: false, detail: `${f.path} lacks: ${missing}`, output: lines.join("\n") };
    const present = f.excludes.find((e) => text.includes(e));
    if (present) return { passed: false, detail: `${f.path} should not contain: ${present}`, output: lines.join("\n") };
    if (f.lint) {
      const lint = lintOf(f.path);
      if (lint) {
        const r = await target.execArgv(lint, RUN_TIMEOUT_MS);
        if (r.exitCode !== 0)
          return { passed: false, detail: `${f.path} has a syntax error`, output: shown(`${r.stdout}${r.stderr}`) };
      }
    }
    lines.push(`${f.path}: ok`);
  }
  return { passed: true, detail: null, output: lines.join("\n") };
}

/** Runs a milestone's tests in the session, one after the other; the web server is started once for all http tests. */
export async function runMilestoneTests(target: CheckTarget, tests: KitTest[]): Promise<LabCheckResult[]> {
  const results: LabCheckResult[] = [];
  let server: { port: number; stop: () => Promise<void> } | string | null = null;
  try {
    for (const test of tests) {
      const adapter = adapterOf(test);
      let outcome: Omit<LabCheckResult, "key" | "title" | "adapter">;
      try {
        if (adapter === "io") outcome = await io(target, test);
        else if (adapter === "http") outcome = await http(target, test, (server ??= await webServer(target)));
        else if (adapter === "unit") outcome = await unit(target, test);
        else if (adapter === "static") outcome = await staticCheck(target, test);
        else if (adapter === "workplace")
          outcome = await workplaceTest(target.execArgv, test.expect, target.onWorkplace);
        else outcome = { passed: false, detail: "browser tests come with the React environment", output: "" };
      } catch (err) {
        outcome = { passed: false, detail: err instanceof Error ? err.message : String(err), output: "" };
      }
      results.push({ key: test.key, title: test.title, adapter, ...outcome });
    }
  } finally {
    if (server && typeof server !== "string")
      await server
        .stop()
        .catch(debugIgnored("labs.test-server-stop", "a test server that is gone already can't be stopped"));
  }
  return results;
}
