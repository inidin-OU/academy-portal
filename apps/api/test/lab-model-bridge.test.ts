import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CreateEnvironmentRequest, EnvSpec, type LabProject } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { CODE_CATALOG, type EnvCatalog } from "../src/labs/environments/catalog.js";
import { resolveEnvironment } from "../src/labs/environments/resolve.js";
import { createEnvironment, environmentView } from "../src/labs/environments/store.js";
import {
  EXEC_ARGV_PROTOCOL,
  MODEL_BRIDGE_PROTOCOL,
  NODE_PROTOCOL,
  NODE_PROTOCOL_OLDEST,
} from "../src/labs/node-protocol.js";
import { registerNode } from "../src/labs/nodes.js";
import type { Sandbox, TerminalSession } from "../src/labs/sandbox.js";
import type { ExecResult, SessionHost, SessionSpec } from "../src/labs/session-host.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { NodeClient, type Transport } from "./lab-node/client.js";
import { dispatchServer } from "./lab-node/dispatch.js";

/**
 * The model bridge (ADR 0548): an environment whose base has it carries it in its description, its sessions ask the
 * node for it, and only nodes of protocol 2 or later get them. Older nodes still run everything else. Since protocol 3
 * (ADR 0558) such sessions start only on nodes of version 3, which run an exec with an argument array; an older node
 * never gets one.
 */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ labs: { ...loadConfig().labs, workers: 0 } }, { nodes: true });
}, 60_000);
afterAll(() => ctx.close());

class MemoryHost implements SessionHost {
  sessions = new Map<string, SessionSpec>();
  async start(spec: SessionSpec) {
    this.sessions.set(spec.id, spec);
  }
  async stop(id: string) {
    this.sessions.delete(id);
  }
  commands: string[] = [];
  argvs: string[][] = [];
  async exec(_id: string, command: string): Promise<ExecResult> {
    this.commands.push(command);
    return { exitCode: 0, stdout: "", stderr: "", durationMs: 1, timedOut: false };
  }
  async execArgv(_id: string, argv: readonly string[]): Promise<ExecResult> {
    this.argvs.push([...argv]);
    return { exitCode: 0, stdout: "", stderr: "", durationMs: 1, timedOut: false };
  }
  async shell(): Promise<TerminalSession> {
    throw new Error("not here");
  }
  async readFiles(id: string) {
    return { ...this.sessions.get(id)?.files };
  }
  async writeFiles() {}
  async list() {
    return [...this.sessions.keys()];
  }
  async tunnel(): Promise<Duplex> {
    throw new Error("not here");
  }
  async saveState() {
    return Buffer.from("");
  }
}

const sandbox: Sandbox = {
  languages: async () => ["php"],
  execute: async () => {
    throw new Error("not used");
  },
};
const capacity = { cpus: 4, memTotalMb: 16_000, memFreeMb: 16_000, load1: 0, running: 0, slots: 4, hosts: true };

describe("an environment with the model bridge", () => {
  it("carries it in its description when its base has it, and only then (other hashes stay)", () => {
    const php = CODE_CATALOG.bases.find((b) => b.key === "php-8.4")!;
    const cat: EnvCatalog = {
      ...CODE_CATALOG,
      bases: [...CODE_CATALOG.bases, { ...php, key: "php-bridge", modelBridge: true }],
    };
    const spec = (base: string) => EnvSpec.parse({ base, blocks: [], preview: { kind: "web-http" } });
    const academy = (base: string) =>
      (resolveEnvironment(spec(base), cat).devcontainer.customizations as { academy: Record<string, unknown> }).academy;
    expect(academy("php-bridge")).toMatchObject({ modelBridge: true });
    expect(academy("php-8.4")).not.toHaveProperty("modelBridge");
    expect(resolveEnvironment(spec("php-8.4"), cat).hash).toBe(resolveEnvironment(spec("php-8.4")).hash);
  });
});

describe("nodes and the model bridge", () => {
  const transport =
    (token: string): Transport =>
    async (method, path, body) => {
      const res = await ctx.app.inject({ method, url: path, headers: bearer(token), payload: body as object });
      return { status: res.statusCode, body: res.body ? res.json() : null };
    };

  it("keeps running nodes of every protocol from the oldest on, with their protocol kept", async () => {
    expect([NODE_PROTOCOL_OLDEST, MODEL_BRIDGE_PROTOCOL, EXEC_ARGV_PROTOCOL, NODE_PROTOCOL]).toEqual([1, 2, 3, 3]);
    const { token, node } = await registerNode(ctx.services.sql, { name: `proto-${randomBytes(3).toString("hex")}` });
    const client = new NodeClient(transport(token));
    for (const protocol of [1, 2, 3]) {
      const res = await client.heartbeat({ version: "v", protocol, languages: ["php"], capacity });
      expect(res.status).toBe("active");
      const [row] = await ctx.services.sql<
        { protocol: number }[]
      >`select (capacity->>'protocol')::int as protocol from lab_nodes where id = ${node.id}`;
      expect(row?.protocol).toBe(protocol);
    }
    await expect(client.heartbeat({ version: "v", protocol: 4, languages: ["php"], capacity })).resolves.toMatchObject({
      status: "draining",
    });
  });

  it("start its sessions only on a node of protocol 3, with the bridge asked for", async () => {
    const key = `bridge-${randomBytes(3).toString("hex")}`;
    // An action of its own: an image of its own, which no other test's node has.
    const spec = { base: "php-8.4", blocks: [], preview: { kind: "none" }, actions: { run: `php ${key}.php` } };
    const id = await createEnvironment(
      ctx.services.sql,
      { tenantId: null, ...CreateEnvironmentRequest.parse({ key, title: "Bridge", spec }) },
      null,
    );
    const env = await environmentView(ctx.services.sql, id);
    const { hash, image } = env.latest.resolution;
    // As the base would make it (a base with modelBridge, the workplace's).
    await ctx.services.sql`
      update lab_environment_versions
      set resolution = jsonb_set(resolution, '{devcontainer,customizations,academy,modelBridge}', 'true')
      where environment_id = ${id}`;
    await ctx.services.sql`update lab_environment_images set status = 'ready' where hash = ${hash}`;

    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const port = (probe.address() as AddressInfo).port;
    await new Promise((resolve) => probe.close(resolve));
    const name = `bridge-${randomBytes(3).toString("hex")}`;
    const { token } = await registerNode(ctx.services.sql, { name, address: `http://127.0.0.1:${port}` });
    const client = new NodeClient(transport(token));
    const host = new MemoryHost();
    const quiet = { info: () => {}, error: () => {} };
    const server = dispatchServer({ sandbox, sessions: host, token, node: () => name, log: quiet });
    await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
    const beat = (protocol: number) =>
      client.heartbeat({
        version: "v",
        protocol,
        languages: ["php"],
        images: [image],
        capacity: { ...capacity, sessions: 0 },
      });

    try {
      const learner = await signup(ctx.app);
      const call = (method: "POST" | "DELETE", url: string, payload?: object) =>
        ctx.app.inject({ method, url, headers: bearer(learner.token), ...(payload ? { payload } : {}) });
      const project: LabProject = (
        await call("POST", "/v1/lab-projects", { title: "Agent", language: "php", environmentId: env.id })
      ).json().project;

      for (const old of [1, 2]) {
        await beat(old);
        const refused = await call("POST", `/v1/lab-projects/${project.id}/session`);
        expect(refused.statusCode).toBe(503);
        expect(refused.json().error).toBe("lab_node_outdated");
        expect(host.sessions.size).toBe(0);
      }

      await beat(3);
      const started = await call("POST", `/v1/lab-projects/${project.id}/session`);
      expect(started.statusCode, started.body).toBe(200);
      const spec = host.sessions.get(started.json().session.id);
      expect(spec).toMatchObject({ image, modelBridge: true });

      // An argument array reaches the node as it was given; data in it is never read by a shell on the way.
      const sessions = ctx.services.labSessions;
      const session = (await sessions.active(project.id))!;
      const hostile = ["workplace", "event", "--json", "$(id)'; reboot #"];
      await sessions.execArgv(session, hostile, 5000);
      expect(host.argvs).toEqual([hostile]);
      // A node that went back to version 2 gets none, only command lines.
      await beat(2);
      await expect(sessions.execArgv(session, ["workplace", "events", "--json"], 5000)).rejects.toMatchObject({
        statusCode: 503,
        code: "lab_node_outdated",
      });
      expect(host.argvs).toHaveLength(1);
      await sessions.exec(session, "echo hi", 5000);
      expect(host.commands).toEqual(["echo hi"]);
      // Nor anything past the bounds (they are the node's too).
      await beat(3);
      await expect(sessions.execArgv(session, ["-rf"], 5000)).rejects.toThrow();
      await expect(sessions.execArgv(session, ["echo", "a\0b"], 5000)).rejects.toThrow();
      expect(host.argvs).toHaveLength(1);
      await call("DELETE", `/v1/lab-projects/${project.id}/session`);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
