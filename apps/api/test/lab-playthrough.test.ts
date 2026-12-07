import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EnvSpec, type AuthResponse, type LabPlaythroughView } from "@academy/contracts";
import { hashPassword } from "../src/auth/passwords.js";
import { clearLimit } from "../src/auth/ratelimit.js";
import { loadConfig } from "../src/config.js";
import { LabAgent } from "./lab-node/agent.js";
import { NodeClient, type Transport } from "./lab-node/client.js";
import { dispatchServer } from "./lab-node/dispatch.js";
import type { KitModelPicker } from "../src/kits/models.js";
import { createEnvironment, environmentView } from "../src/labs/environments/store.js";
import { registerNode } from "../src/labs/nodes.js";
import { PlaythroughRunner } from "../src/labs/playthrough.js";
import type { Sandbox, TerminalSession } from "../src/labs/sandbox.js";
import type { ExecResult, SessionHost, SessionSpec } from "../src/labs/session-host.js";
import {
  bearer,
  consoleStandIn,
  createTestApp,
  platformJobRunner,
  runPlatformJob,
  type TestContext,
} from "./helpers.js";

/** Play-through runs (ADR 0192): control runs with reference solutions, agent runs with a model. */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ labs: { ...loadConfig().labs, workers: 0 } }, { nodes: true });
}, 60_000);
afterAll(() => ctx.close());

/** A session whose program prints out.txt: what a milestone's io check sees depends on the files. */
class FileHost implements SessionHost {
  sessions = new Map<string, { spec: SessionSpec; files: Record<string, string> }>();
  async start(spec: SessionSpec) {
    this.sessions.set(spec.id, { spec, files: { ...spec.files } });
  }
  async stop(id: string) {
    this.sessions.delete(id);
  }
  async exec(id: string, command: string): Promise<ExecResult> {
    const files = this.sessions.get(id)?.files ?? {};
    const stdout = /base64 -d/.test(command) ? (files["out.txt"] ?? "") : "";
    return { exitCode: 0, stdout, stderr: "", durationMs: 1, timedOut: false };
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
    throw new Error("no web server here");
  }
  async saveState() {
    return Buffer.from("data");
  }
}

/** A play-through's row, as the admin console reads it. */
type Played = Pick<LabPlaythroughView, "status" | "waitReason" | "milestones" | "log" | "runProjectId"> & {
  createdBy: string | null;
};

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

async function contentMember(): Promise<{ token: string; accountId: string }> {
  const email = `content-${randomBytes(4).toString("hex")}@playthrough.test`;
  const password = "Platform pass phrase 7!";
  const [a] = await ctx.services.sql<{ id: string }[]>`
    insert into accounts (email, name, password_hash, email_verified_at) values (${email}, 'Cora Content', ${await hashPassword(password)}, now()) returning id
  `;
  await clearLimit(ctx.services.redis, "login-ip:127.0.0.1");
  const token = (
    (
      await ctx.app.inject({ method: "POST", url: "/v1/auth/login", payload: { email, password } })
    ).json() as AuthResponse
  ).token;
  await consoleStandIn(ctx).referenceAuthor(a!.id, true);
  return { token, accountId: a!.id };
}

/** A model that answers with the files it is given, one answer per call. */
function scriptedPicker(
  answers: { files: { path: string; content: string }[]; note?: string }[],
): KitModelPicker & { prompts: string[] } {
  const prompts: string[] = [];
  const pick = (async () => ({
    provider: "test",
    model: "scripted",
    llm: {
      generateJson: async (req: { prompt: string }) => {
        prompts.push(req.prompt);
        const value = answers.shift() ?? { files: [] };
        return {
          value: { remove: [], note: "", ...value },
          model: "scripted",
          usage: { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 },
        };
      },
    },
  })) as unknown as KitModelPicker & { prompts: string[] };
  pick.prompts = prompts;
  return pick;
}

describe("play-through runs", () => {
  it("control runs check references, agent runs work through the milestones, and both stop where they should", async () => {
    const content = await contentMember();
    // The platform's environment, written the way the admin console writes it.
    const envId = await createEnvironment(
      ctx.services.sql,
      {
        tenantId: null,
        key: `php-pt-${randomBytes(3).toString("hex")}`,
        title: "PHP",
        description: "",
        template: false,
        spec: EnvSpec.parse({ base: "php-8.4", blocks: ["sqlite"], preview: { kind: "web-http" } }),
      },
      null,
    );
    const env = await environmentView(ctx.services.sql, envId);
    await ctx.services
      .sql`update lab_environment_images set status = 'ready' where hash = ${env.latest.resolution.hash}`;

    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const port = (probe.address() as AddressInfo).port;
    await new Promise((resolve) => probe.close(resolve));
    const host = new FileHost();
    const { token } = await registerNode(ctx.services.sql, {
      name: `pt-${randomBytes(3).toString("hex")}`,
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

    const call = (method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
      ctx.app.inject({ method, url, headers: bearer(content.token), ...(payload ? { payload } : {}) });
    const runner = (pick?: KitModelPicker) =>
      new PlaythroughRunner({
        sql: ctx.services.sql,
        sessions: ctx.services.labSessions,
        states: ctx.services.labStates,
        log: quiet,
        pick,
      });
    // The admin console starts a run through a platform job and reads its row for its progress.
    const jobs = platformJobRunner(ctx);
    const start = (payload: object) => runPlatformJob(ctx, jobs, "playthrough_start", payload);
    const started = async (payload: object) => {
      const job = await start(payload);
      expect(job.status, job.errorDetail ?? "").toBe("done");
      return job.result!.playthroughId as string;
    };
    const view = async (id: string) =>
      (
        await ctx.services.sql<Played[]>`
      select status, wait_reason, milestones, log, run_project_id, created_by from lab_playthroughs where id = ${id}`
      )[0]!;

    try {
      // The team's reference project: two milestones with references; the second one's tests prove too little.
      // The course team has the lab without Pro, sessions included, for its reference projects.
      const made = await call("POST", "/v1/lab-projects", {
        title: "Rezeptbuch",
        language: "php",
        environmentId: env.id,
        files: { "index.php": "<?php" },
      });
      expect(made.statusCode, made.body).toBe(201);
      const projectId = (made.json().project as { id: string }).id;
      const opened = await call("POST", `/v1/lab-projects/${projectId}/session`);
      expect(opened.statusCode, opened.body).toBe(200);
      expect(
        (
          await ctx.app.inject({
            method: "DELETE",
            url: `/v1/lab-projects/${projectId}/session`,
            headers: bearer(content.token),
          })
        ).statusCode,
      ).toBe(200);
      const set = await call("PUT", `/v1/lab-projects/${projectId}/milestones`, {
        milestones: [
          {
            key: "soup",
            title: "Suppe",
            goal: "Das Programm nennt die Suppe.",
            tests: [{ key: "io", title: "Nennt Suppe", expect: { contains: ["Suppe"] } }],
            reference: { "index.php": "<?php", "out.txt": "Suppe" },
          },
          {
            key: "file",
            title: "Datei",
            goal: "index.php bleibt da.",
            tests: [{ key: "st", title: "index.php", adapter: "static", files: [{ path: "index.php" }], expect: {} }],
            reference: { "index.php": "<?php", "out.txt": "Suppe" },
          },
        ],
      });
      expect(set.statusCode, set.body).toBe(200);

      // Control run.
      const control = await started({ projectId, kind: "control" });
      expect(await start({ projectId, kind: "control" })).toMatchObject({
        status: "failed",
        error: "lab_playthrough_running",
      });
      expect(await runner().processNext()).toBe(true);
      const done = await view(control);
      // It runs as the project's owner: the course team's member who made it.
      expect(done.createdBy).toBe(content.accountId);
      expect(done.status, JSON.stringify(done.log)).toBe("passed");
      expect(done.milestones.map((m) => [m.key, m.before, m.passed])).toEqual([
        ["soup", "failed", true],
        ["file", "passed", true],
      ]);
      expect(done.milestones[0]!.checkpointId).toBeTruthy();
      expect(done.milestones[1]!.note).toContain("prove too little");
      // It worked in a copy, and the session is gone again; the project itself is as it was.
      expect(done.runProjectId).not.toBe(projectId);
      const [source] = (await ctx.services.sql`select files from lab_projects where id = ${projectId}`) as unknown as [
        { files: Record<string, string> },
      ];
      expect(source.files).toEqual({ "index.php": "<?php" });
      expect(host.sessions.size).toBe(0);

      // Agent run: wrong at first, then right; the model sees the goal and the failed check, not the expected text.
      const pick = scriptedPicker([
        { files: [{ path: "out.txt", content: "Brot" }] },
        { files: [{ path: "out.txt", content: "Suppe" }], note: "names the soup" },
        { files: [] },
      ]);
      const agentRun = await started({ projectId, kind: "agent", attempts: 3, costCap: 1 });
      await runner(pick).processNext();
      const played = await view(agentRun);
      expect(played.status, JSON.stringify(played.log)).toBe("passed");
      expect(played.milestones.map((m) => [m.key, m.passed, m.attempts])).toEqual([
        ["soup", true, 2],
        ["file", true, 1],
      ]);
      expect(pick.prompts[0]).toContain("Das Programm nennt die Suppe.");
      expect(pick.prompts[0]).not.toContain('"Suppe"');
      expect(pick.prompts[1]).toContain("Your last try failed");

      // At its cost cap a run waits, and goes on with a higher one.
      const capped = await started({ projectId, kind: "agent", costCap: 0.1 });
      await ctx.services.sql`update lab_playthroughs set cost_eur = 0.2 where id = ${capped}`;
      await runner(scriptedPicker([])).processNext();
      expect(await view(capped)).toMatchObject({ status: "waiting", waitReason: "cost" });
      // The console cancels a waiting run in its row.
      await ctx.services
        .sql`update lab_playthroughs set status = 'cancelled', finished_at = now(), locked_until = null where id = ${capped} and status = 'waiting'`;
      const listed = await ctx.services.sql<
        { status: string }[]
      >`select status from lab_playthroughs where project_id = ${projectId} order by created_at desc`;
      expect(listed.map((p) => p.status)).toEqual(["cancelled", "passed", "passed"]);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }, 120_000);
});
