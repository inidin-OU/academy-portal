import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { Duplex } from "node:stream";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import {
  CreateEnvironmentRequest,
  type EnvironmentView,
  type LabProject,
  type LabSessionView,
} from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { LabAgent } from "./lab-node/agent.js";
import { NodeClient, type Transport } from "./lab-node/client.js";
import { dispatchServer } from "./lab-node/dispatch.js";
import { createEnvironment, environmentView } from "../src/labs/environments/store.js";
import { registerNode } from "../src/labs/nodes.js";
import type { Sandbox, TerminalSession } from "../src/labs/sandbox.js";
import type { ExecResult, SessionHost, SessionSpec } from "../src/labs/session-host.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ labs: { ...loadConfig().labs, workers: 0 } }, { nodes: true });
}, 60_000);
afterAll(() => ctx.close());

/** Stands in for docker on the node: sessions as folders in memory. */
class MemoryHost implements SessionHost {
  sessions = new Map<string, { spec: SessionSpec; files: Record<string, string> }>();
  async start(spec: SessionSpec) {
    this.sessions.set(spec.id, { spec, files: { ...spec.files } });
    this.restored.push(spec.state ? spec.state.toString() : null);
  }
  async stop(id: string) {
    this.sessions.delete(id);
  }
  async exec(_id: string, command: string): Promise<ExecResult> {
    return { exitCode: 0, stdout: `ran ${command}\n`, stderr: "", durationMs: 1, timedOut: false };
  }
  async shell(): Promise<TerminalSession> {
    const listeners: ((chunk: Buffer) => void)[] = [];
    let end: (code: number | null) => void = () => {};
    return {
      input: (data) => listeners.forEach((l) => l(Buffer.from(`$ ${data}`))),
      onData: (l) => listeners.push(l),
      kill: () => end(null),
      done: new Promise((resolve) => (end = resolve)),
    };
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
    throw new Error("no preview here");
  }
  /** What the session's databases would hold, and the state each start was given. */
  data = new Map<string, string>();
  restored: (string | null)[] = [];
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

describe("lab sessions", () => {
  it("run a project in its environment on a node, with its buttons, files and shell, and save it when they stop", async () => {
    // An environment whose image is built.
    const env = await platformEnvironment({
      key: `php-sess-${randomBytes(3).toString("hex")}`,
      title: "PHP Web",
      spec: { base: "php-8.4", blocks: ["mariadb"], preview: { kind: "web-http" } },
    });
    const image = env.latest.resolution.image;
    await ctx.services
      .sql`update lab_environment_images set status = 'ready' where hash = ${env.latest.resolution.hash}`;

    // A node that has the image, with its dispatch server.
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const port = (probe.address() as AddressInfo).port;
    await new Promise((resolve) => probe.close(resolve));
    const host = new MemoryHost();
    const { token } = await registerNode(ctx.services.sql, {
      name: `sess-${randomBytes(3).toString("hex")}`,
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
      images: [image],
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
      const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
        ctx.app.inject({ method, url, headers: bearer(learner.token), ...(payload ? { payload } : {}) });
      const made = await call("POST", "/v1/lab-projects", {
        title: "Recipes",
        language: "python",
        environmentId: env.id,
      });
      expect(made.statusCode, made.body).toBe(201);
      let project: LabProject = made.json().project;
      // The environment decides the language, and the lab shows its buttons and preview.
      expect(project).toMatchObject({
        language: "php",
        environment: { environmentId: env.id, version: 1, imageReady: true, preview: { kind: "web-http", port: 8080 } },
      });
      expect(project.environment!.actions).toEqual(expect.arrayContaining(["start", "run"]));

      const started = await call("POST", `/v1/lab-projects/${project.id}/session`);
      expect(started.statusCode, started.body).toBe(200);
      const session: LabSessionView = started.json().session;
      expect(session.status).toBe("running");
      const onNode = host.sessions.get(session.id)!;
      expect(onNode.spec).toMatchObject({ image, services: [{ name: "mariadb" }] });
      expect(onNode.files).toEqual(project.files);
      // Starting again gives the same session.
      expect((await call("POST", `/v1/lab-projects/${project.id}/session`)).json().session.id).toBe(session.id);

      // The editor's save reaches the session at once, deletions too.
      const saved = await call("PUT", `/v1/lab-projects/${project.id}`, {
        files: { "index.php": "<?php echo 'neu';" },
        revision: project.revision,
      });
      expect(saved.statusCode, saved.body).toBe(200);
      project = saved.json().project;
      expect(host.sessions.get(session.id)!.files).toEqual({ "index.php": "<?php echo 'neu';" });

      const action = await call("POST", `/v1/lab-projects/${project.id}/session/actions/start`);
      expect(action.statusCode, action.body).toBe(200);
      expect(action.json().result).toMatchObject({ action: "start", exitCode: 0 });
      expect(action.json().result.stdout).toContain("php -S 0.0.0.0:8080");
      expect((await call("POST", `/v1/lab-projects/${project.id}/session/actions/deploy`)).json().error).toBe(
        "lab_action_unknown",
      );

      // What the session made goes into the project on request.
      host.sessions.get(session.id)!.files["composer.lock"] = "{}";
      const synced = await call("POST", `/v1/lab-projects/${project.id}/session/sync`);
      expect(synced.statusCode, synced.body).toBe(200);
      expect(Object.keys(synced.json().project.files).sort()).toEqual(["composer.lock", "index.php"]);

      // One session per person.
      const other: LabProject = (
        await call("POST", "/v1/lab-projects", { title: "Second", language: "php", environmentId: env.id })
      ).json().project;
      expect((await call("POST", `/v1/lab-projects/${other.id}/session`)).json().error).toBe("lab_session_elsewhere");

      // A shell in the session, through the API and the node.
      const url = await ctx.app.listen({ host: "127.0.0.1", port: 0 });
      const ws = new WebSocket(`${url.replace("http", "ws")}/v1/lab-session-shell`);
      await new Promise((resolve) => ws.once("open", resolve));
      ws.send(JSON.stringify({ token: learner.token, projectId: project.id, cols: 80, rows: 24 }));
      const echoed = new Promise<string>((resolve) =>
        ws.on("message", (data: Buffer, binary: boolean) => binary && resolve(data.toString())),
      );
      await new Promise<void>((resolve) =>
        ws.on(
          "message",
          (data: Buffer, binary: boolean) => !binary && JSON.parse(data.toString()).op === "ready" && resolve(),
        ),
      );
      ws.send(JSON.stringify({ op: "input", data: "ls" }));
      expect(await echoed).toBe("$ ls");
      ws.close();

      // Stopping saves the files and throws the session away.
      host.sessions.get(session.id)!.files["notes.txt"] = "made in the shell";
      host.data.set(session.id, "recipes: soup, bread");
      const stopped = await call("DELETE", `/v1/lab-projects/${project.id}/session`);
      expect(stopped.json().session).toMatchObject({ status: "stopped", stopReason: "stopped" });
      expect(host.sessions.has(session.id)).toBe(false);
      expect(Object.keys((await call("GET", `/v1/lab-projects/${project.id}`)).json().project.files).sort()).toEqual([
        "composer.lock",
        "index.php",
        "notes.txt",
      ]);

      // Its data was saved, encrypted, and the next session starts from it.
      expect(host.restored[0]).toBeNull();
      const [state] = await ctx.services.sql<
        { bytes: number; storageKey: string }[]
      >`select bytes, storage_key from lab_project_states where project_id = ${project.id} and kind = 'latest'`;
      expect(Number(state!.bytes)).toBe("recipes: soup, bread".length);
      const raw = await ctx.services.store.get(state!.storageKey);
      const chunks: Buffer[] = [];
      for await (const c of raw!) chunks.push(c as Buffer);
      expect(Buffer.concat(chunks).toString()).not.toContain("recipes");
      const resumed: LabSessionView = (await call("POST", `/v1/lab-projects/${project.id}/session`)).json().session;
      expect(host.restored.at(-1)).toBe("recipes: soup, bread");
      await call("DELETE", `/v1/lab-projects/${project.id}/session`);
      expect(resumed.id).not.toBe(session.id);

      // A session left alone stops by itself.
      const again: LabSessionView = (await call("POST", `/v1/lab-projects/${other.id}/session`)).json().session;
      await ctx.services
        .sql`update lab_sessions set last_active_at = now() - interval '20 minutes' where id = ${again.id}`;
      await ctx.services.labSessions.sweep();
      expect((await call("GET", `/v1/lab-projects/${other.id}/session`)).json().session).toMatchObject({
        status: "stopped",
        stopReason: "idle",
      });

      // A stranger sees nothing of it.
      const stranger = await signup(ctx.app);
      expect(
        (
          await ctx.app.inject({
            method: "GET",
            url: `/v1/lab-projects/${project.id}/session`,
            headers: bearer(stranger.token),
          })
        ).statusCode,
      ).toBe(404);
    } finally {
      server.close();
    }
  });

  it("refuse a project without an environment or whose image isn't built", async () => {
    const learner = await signup(ctx.app);
    const plain: LabProject = (
      await ctx.app.inject({
        method: "POST",
        url: "/v1/lab-projects",
        headers: bearer(learner.token),
        payload: { title: "Plain", language: "python" },
      })
    ).json().project;
    expect(plain.environment).toBeNull();
    expect(
      (
        await ctx.app.inject({
          method: "POST",
          url: `/v1/lab-projects/${plain.id}/session`,
          headers: bearer(learner.token),
        })
      ).json().error,
    ).toBe("lab_no_environment");

    const env = await platformEnvironment({
      key: `py-sess-${randomBytes(3).toString("hex")}`,
      title: "Python",
      spec: { base: "python-3.12", blocks: ["pytest"], preview: { kind: "none" } },
    });
    const waiting: LabProject = (
      await ctx.app.inject({
        method: "POST",
        url: "/v1/lab-projects",
        headers: bearer(learner.token),
        payload: { title: "Py", language: "python", environmentId: env.id },
      })
    ).json().project;
    expect(waiting.environment?.imageReady).toBe(false);
    expect(
      (
        await ctx.app.inject({
          method: "POST",
          url: `/v1/lab-projects/${waiting.id}/session`,
          headers: bearer(learner.token),
        })
      ).json().error,
    ).toBe("lab_environment_not_ready");
  });
});
