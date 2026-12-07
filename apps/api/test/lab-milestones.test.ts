import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CreateEnvironmentRequest,
  type EnvironmentView,
  type LabMilestoneCheck,
  type LabMilestoneView,
  type LabProject,
} from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { LabAgent } from "./lab-node/agent.js";
import { NodeClient, type Transport } from "./lab-node/client.js";
import { dispatchServer } from "./lab-node/dispatch.js";
import { junitCases } from "../src/labs/milestone-tests.js";
import { NODE_PROTOCOL } from "../src/labs/node-protocol.js";
import { createEnvironment, environmentView } from "../src/labs/environments/store.js";
import { registerNode } from "../src/labs/nodes.js";
import type { Sandbox, TerminalSession } from "../src/labs/sandbox.js";
import type { ExecResult, SessionHost, SessionSpec } from "../src/labs/session-host.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/** Milestones of lab projects (ADR 0190): tests in the session, checkpoints, going back. */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ labs: { ...loadConfig().labs, workers: 0 } }, { nodes: true });
}, 60_000);
afterAll(() => ctx.close());

const JUNIT = `<?xml version="1.0"?><testsuites><testsuite name="RecipeTest">
  <testcase name="testList" class="RecipeTest" classname="RecipeTest" time="0.01"/>
  <testcase name="testAdd" class="RecipeTest" classname="RecipeTest" time="0.01"><failure>expected 2</failure></testcase>
</testsuite></testsuites>`;

/** Stands in for docker on the node: it understands the adapters' commands and runs a real web server for the http tests. */
class CheckingHost implements SessionHost {
  sessions = new Map<string, { spec: SessionSpec; files: Record<string, string> }>();
  data = new Map<string, string>();
  restored: (string | null)[] = [];
  web: Server | null = null;
  junit = "";
  async start(spec: SessionSpec) {
    this.sessions.set(spec.id, { spec, files: { ...spec.files } });
    this.restored.push(spec.state ? spec.state.toString() : null);
  }
  async stop(id: string) {
    this.sessions.delete(id);
  }
  /** Argument arrays (ADR 0558): the syntax check, with the file's name as an argument of its own. */
  argvs: string[][] = [];
  async execArgv(id: string, argv: readonly string[]): Promise<ExecResult> {
    this.argvs.push([...argv]);
    const [program, flag, path = ""] = argv;
    const text = this.sessions.get(id)!.files[path.replace(/^\.\//, "")];
    if (program !== "php" || flag !== "-l" || text === undefined)
      return { exitCode: 127, stdout: "", stderr: "not here", durationMs: 1, timedOut: false };
    const bad = text.includes("SYNTAX");
    return {
      exitCode: bad ? 255 : 0,
      stdout: bad ? "PHP Parse error" : "No syntax errors detected",
      stderr: "",
      durationMs: 1,
      timedOut: false,
    };
  }
  async exec(id: string, command: string): Promise<ExecResult> {
    const ok = (stdout: string, exitCode = 0): ExecResult => ({
      exitCode,
      stdout,
      stderr: "",
      durationMs: 1,
      timedOut: false,
    });
    const io = /^printf %s '([A-Za-z0-9+/=]*)' \| base64 -d \| \((.*)\)$/.exec(command);
    if (io) return ok(`Rezepte für ${Buffer.from(io[1]!, "base64").toString()}\n`);
    if (command.includes("--log-junit")) {
      this.junit = JUNIT;
      return ok("PHPUnit 11\n.F\n", 1);
    }
    if (command.startsWith("cat /workspace/.data/academy-junit.xml")) return ok(this.junit);
    if (command.startsWith("setsid ")) {
      this.web = createServer((req, res) =>
        res
          .writeHead(200, { "content-type": "text/html", "set-cookie": "s=1" })
          .end(`<h1>Rezepte</h1><p>${req.url} ${req.headers.cookie ?? ""}</p>`),
      );
      await new Promise<void>((resolve) => this.web!.listen(0, "127.0.0.1", resolve));
      return ok("");
    }
    if (command.startsWith("kill ")) {
      await new Promise((resolve) => this.web?.close(resolve));
      this.web = null;
      return ok("");
    }
    return ok(`ran ${command}\n`);
  }
  async shell(): Promise<TerminalSession> {
    return { input: () => {}, onData: () => {}, kill: () => {}, done: Promise.resolve(0) };
  }
  async readFiles(id: string) {
    return { ...this.sessions.get(id)!.files };
  }
  async writeFiles(id: string, files: Record<string, string>, removed: string[]) {
    const s = this.sessions.get(id)!;
    Object.assign(s.files, files);
    for (const name of removed) delete s.files[name];
  }
  async list() {
    return [...this.sessions.keys()];
  }
  async tunnel(): Promise<Duplex> {
    if (!this.web) throw new Error("nothing listens there");
    const socket = connect((this.web.address() as AddressInfo).port, "127.0.0.1");
    await new Promise<void>((resolve, reject) => socket.once("connect", resolve).once("error", reject));
    return socket;
  }
  async saveState(id: string) {
    return Buffer.from(this.data.get(id) ?? "nothing");
  }
}

const transport =
  (token: string): Transport =>
  async (method, path, body) => {
    const res = await ctx.app.inject({ method, url: path, headers: bearer(token), payload: body as object });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };
const quiet = { info: () => {}, error: () => {} };
const sandbox: Sandbox = {
  languages: async () => ["php"],
  execute: async () => {
    throw new Error("not used");
  },
};

/** A platform lab environment, written the way the admin console writes it (ADR 0183). */
async function platformEnvironment(input: object): Promise<EnvironmentView> {
  const id = await createEnvironment(
    ctx.services.sql,
    { tenantId: null, ...CreateEnvironmentRequest.parse(input) },
    null,
  );
  return environmentView(ctx.services.sql, id);
}

describe("JUnit reports", () => {
  it("reads each test case and whether it passed", () => {
    expect(junitCases(JUNIT)).toEqual([
      { name: "testList", className: "RecipeTest", passed: true },
      { name: "testAdd", className: "RecipeTest", passed: false },
    ]);
  });
});

describe("milestones of lab projects", () => {
  it("check a milestone's tests in the session, keep a checkpoint, and go back to it", async () => {
    const env = await platformEnvironment({
      key: `php-ms-${randomBytes(3).toString("hex")}`,
      title: "PHP Web",
      spec: {
        base: "php-8.4",
        blocks: ["sqlite", "phpunit"],
        preview: { kind: "web-http" },
        tests: ["io", "http", "unit-junit", "static"],
      },
    });
    await ctx.services
      .sql`update lab_environment_images set status = 'ready' where hash = ${env.latest.resolution.hash}`;

    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const port = (probe.address() as AddressInfo).port;
    await new Promise((resolve) => probe.close(resolve));
    const host = new CheckingHost();
    const { token } = await registerNode(ctx.services.sql, {
      name: `ms-${randomBytes(3).toString("hex")}`,
      address: `http://127.0.0.1:${port}`,
    });
    const client = new NodeClient(transport(token));
    const agent = new LabAgent({
      client,
      sandbox,
      sessions: host,
      slots: 1,
      version: "test",
      log: quiet,
      claimWaitMs: 0,
    });
    await agent.heartbeat();
    await client.heartbeat({
      version: "test",
      protocol: NODE_PROTOCOL,
      languages: ["php"],
      images: [env.latest.resolution.image],
      capacity: {
        cpus: 4,
        memTotalMb: 16_000,
        memFreeMb: 16_000,
        load1: 0,
        running: 0,
        slots: 4,
        hosts: true,
        sessions: 0,
      },
    });
    const server = dispatchServer({ sandbox, sessions: host, token, node: () => agent.nodeName, log: quiet });
    await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));

    try {
      const learner = await signup(ctx.app);
      const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object, as = learner.token) =>
        ctx.app.inject({ method, url, headers: bearer(as), ...(payload ? { payload } : {}) });
      const project: LabProject = (
        await call("POST", "/v1/lab-projects", { title: "Rezeptbuch", language: "php", environmentId: env.id })
      ).json().project;

      // Milestones only for projects in an environment.
      const exercise: LabProject = (
        await call("POST", "/v1/lab-projects", { title: "Übung", language: "python" })
      ).json().project;
      expect((await call("PUT", `/v1/lab-projects/${exercise.id}/milestones`, { milestones: [] })).statusCode).toBe(
        409,
      );

      const set = await call("PUT", `/v1/lab-projects/${project.id}/milestones`, {
        milestones: [
          {
            key: "list",
            title: "Rezepte anzeigen",
            goal: "Die Startseite listet die Rezepte.",
            tests: [
              { key: "greets", title: "Begrüßt", stdin: "Lea", expect: { contains: ["Rezepte für Lea"] } },
              {
                key: "page",
                title: "Startseite",
                http: [
                  { method: "GET", path: "/" },
                  { method: "GET", path: "/list" },
                ],
                expect: { contains: ["Rezepte", "s=1"], status: 200 },
              },
              { key: "unit", title: "Liste getestet", adapter: "unit", expect: { passed: ["RecipeTest::testList"] } },
              {
                key: "files",
                title: "Code da",
                adapter: "static",
                files: [{ path: "index.php", contains: ["<?php"], lint: true }],
                expect: {},
              },
            ],
          },
          {
            key: "add",
            title: "Rezepte anlegen",
            tests: [{ key: "all", title: "Alle Tests", adapter: "unit", expect: {} }],
          },
        ],
      });
      expect(set.statusCode, set.body).toBe(200);
      expect((set.json().milestones as LabMilestoneView[]).map((m) => [m.key, m.tests])).toEqual([
        ["list", 4],
        ["add", 1],
      ]);

      // No session: nothing to check in.
      expect((await call("POST", `/v1/lab-projects/${project.id}/milestones/list/check`)).statusCode).toBe(409);
      const session = (await call("POST", `/v1/lab-projects/${project.id}/session`)).json().session as { id: string };
      host.data.set(session.id, "recipes: soup");

      const first = await call("POST", `/v1/lab-projects/${project.id}/milestones/list/check`);
      expect(first.statusCode, first.body).toBe(200);
      const check = first.json().check as LabMilestoneCheck;
      expect(check.results.map((r) => [r.key, r.adapter, r.passed, r.detail])).toEqual([
        ["greets", "io", true, null],
        ["page", "http", true, null],
        ["unit", "unit", true, null],
        ["files", "static", true, null],
      ]);
      expect(check.passed).toBe(true);
      expect(check.checkpointId).toBeTruthy();
      // The web server the check started is gone again.
      expect(host.web).toBeNull();
      expect(host.argvs).toContainEqual(["php", "-l", "./index.php"]);
      // Passing again replaces the checkpoint (and its data) instead of keeping both.
      const again = (await call("POST", `/v1/lab-projects/${project.id}/milestones/list/check`)).json()
        .check as LabMilestoneCheck;
      expect(again.passed).toBe(true);
      expect(again.checkpointId).toBe(check.checkpointId);
      expect(
        (
          await ctx.services
            .sql`select 1 from lab_project_states where project_id = ${project.id} and kind = 'milestone'`
        ).length,
      ).toBe(1);

      // A milestone whose tests don't all pass keeps no checkpoint.
      const second = (await call("POST", `/v1/lab-projects/${project.id}/milestones/add/check`)).json()
        .check as LabMilestoneCheck;
      expect(second.passed).toBe(false);
      expect(second.results[0]!.detail).toContain("testAdd");
      expect(second.checkpointId).toBeNull();

      const listed = (await call("GET", `/v1/lab-projects/${project.id}/milestones`)).json()
        .milestones as LabMilestoneView[];
      expect(listed[0]).toMatchObject({ key: "list", lastCheck: { passed: true }, checkpoint: { withData: true } });
      expect(listed[1]).toMatchObject({ key: "add", lastCheck: { passed: false }, checkpoint: null });
      // Someone else sees none of it.
      const other = await signup(ctx.app);
      expect(
        (await call("POST", `/v1/lab-projects/${project.id}/milestones/list/check`, undefined, other.token)).statusCode,
      ).toBe(404);

      // Later work, in files and data; then back to the milestone.
      host.sessions.get(session.id)!.files["index.php"] = "<?php // later, broken SYNTAX";
      host.data.set(session.id, "recipes: soup, cake");
      const back = await call("POST", `/v1/lab-projects/${project.id}/milestones/list/restore`);
      expect(back.statusCode, back.body).toBe(200);
      expect((back.json().project as LabProject).files["index.php"]).not.toContain("later");
      expect((await call("GET", `/v1/lab-projects/${project.id}/session`)).json().session?.status).not.toBe("running");
      // The next session starts from the milestone's data.
      await call("POST", `/v1/lab-projects/${project.id}/session`);
      expect(host.restored.at(-1)).toBe("recipes: soup");
      await call("DELETE", `/v1/lab-projects/${project.id}/session`);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      host.web?.close();
    }
  }, 120_000);
});
