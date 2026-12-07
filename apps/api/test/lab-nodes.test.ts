import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import type { AuthResponse, LabLanguage, LabProject, LabRun } from "@academy/contracts";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";
import { LabAgent } from "./lab-node/agent.js";
import { fetchTransport, NodeClient, type Transport } from "./lab-node/client.js";
import { dispatchServer } from "./lab-node/dispatch.js";
import { checkTicket, hashNodeToken, makeTicket } from "../src/labs/dispatch-ticket.js";
import { registerNode, setNodeStatus } from "../src/labs/nodes.js";
import { type Sandbox, type SandboxResult, type TerminalSession } from "../src/labs/sandbox.js";

let ctx: TestContext;
beforeAll(async () => {
  // The API runs no code itself: executions go to the agents of these tests (ADR 0182).
  ctx = await createTestApp(
    {
      labs: { ...loadConfig().labs, workers: 0, maxActivePerUser: 3 },
    },
    { nodes: true },
  );
});
afterAll(() => ctx.close());

const quiet = { info: () => {}, error: () => {} };

/**
 * Stands in for the sandbox on the node: the path through the nodes is what these tests check
 * (labs.test.ts checks the sandboxes). It prints standard input backwards, or the code it was given.
 */
const fakeRun: Sandbox = {
  languages: async () => ["python"],
  execute: async (req): Promise<SandboxResult> => ({
    stdout: `${req.stdin?.trim() ? [...req.stdin.trim()].reverse().join("") : req.code}
`,
    stderr: "",
    exitCode: 0,
    timedOut: false,
    durationMs: 1,
    tests: [],
  }),
};

/** The node's calls, through the app instead of HTTP. */
const transport =
  (token: string): Transport =>
  async (method, path, body) => {
    const res = await ctx.app.inject({ method, url: path, headers: bearer(token), payload: body as object });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };

async function agentFor(name: string, opts: { tenantId?: string; address?: string; sandbox?: Sandbox } = {}) {
  const { token } = await registerNode(ctx.services.sql, {
    name,
    tenantId: opts.tenantId ?? null,
    address: opts.address ?? null,
  });
  const agent = new LabAgent({
    client: new NodeClient(transport(token)),
    sandbox: opts.sandbox ?? fakeRun,
    slots: 1,
    version: "test",
    log: quiet,
    claimWaitMs: 0,
  });
  await agent.heartbeat();
  return { agent, token };
}

/** Lets the agent take work until it has run one execution. */
async function runOne(agent: LabAgent, tries = 200): Promise<void> {
  for (let i = 0; i < tries; i++) {
    if (await agent.runNext()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("the agent got no work");
}

const uniqueName = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 8)}`;

describe("lab nodes", () => {
  it("take only calls with a node's token", async () => {
    const beat = {
      version: "x",
      languages: ["python"],
      capacity: { cpus: 1, memTotalMb: 1, memFreeMb: 1, load1: 0, running: 0, slots: 1 },
    };
    expect((await ctx.app.inject({ method: "POST", url: "/v1/lab-nodes/heartbeat", payload: beat })).statusCode).toBe(
      401,
    );
    expect(
      (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/lab-nodes/heartbeat",
          headers: bearer("ln_not-a-real-token-at-all-0000"),
          payload: beat,
        })
      ).statusCode,
    ).toBe(401);
    const name = uniqueName("auth");
    const { token } = await registerNode(ctx.services.sql, { name });
    const ok = await ctx.app.inject({
      method: "POST",
      url: "/v1/lab-nodes/heartbeat",
      headers: bearer(token),
      payload: beat,
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toEqual({ status: "active", node: name });
    // A person's token is no node's.
    const person = await signup(ctx.app);
    expect(
      (await ctx.app.inject({ method: "POST", url: "/v1/lab-nodes/claim", headers: bearer(person.token), payload: {} }))
        .statusCode,
    ).toBe(401);
    await setNodeStatus(ctx.services.sql, name, "removed");
  });

  it("run a learner's code for the API, which grades it as before", async () => {
    const { agent } = await agentFor(uniqueName("shared"));
    const owner: AuthResponse = await signup(ctx.app);
    const call = (method: "GET" | "POST", url: string, payload?: object) =>
      ctx.app.inject({ method, url, headers: bearer(owner.token), ...(payload ? { payload } : {}) });
    const project: LabProject = (
      await call("POST", "/v1/lab-projects", {
        title: "Echo",
        language: "python",
        files: { "main.py": "print(input()[::-1])\n" },
      })
    ).json().project;
    const queued = await call("POST", `/v1/lab-projects/${project.id}/runs`, { stdin: "olleh\n" });
    expect(queued.statusCode, queued.body).toBe(202);
    const processing = ctx.services.labs.processNext();
    await runOne(agent);
    expect(await processing).toBe(true);
    const run: LabRun = (await call("GET", `/v1/lab-runs/${queued.json().run.id}`)).json().run;
    expect(run, JSON.stringify(run)).toMatchObject({ status: "done", stdout: "hello\n", exitCode: 0 });
  });

  it("send an organisation's work to its own nodes and everyone else's to the shared pool", async () => {
    const own = await signup(ctx.app);
    const other = await signup(ctx.app);
    const shared = (await agentFor(uniqueName("shared"))).agent;
    const mine = (await agentFor(uniqueName("own"), { tenantId: own.user.tenantId })).agent;
    const sandbox = ctx.services.sandbox;
    const program = { language: "python" as LabLanguage, code: "print('hi')", timeoutMs: 5000 };

    const ownRun = sandbox.execute({ ...program, owner: own.user.tenantId });
    // The shared pool's node never takes the organisation's execution.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await shared.runNext()).toBe(false);
    await runOne(mine);
    expect((await ownRun).stdout).toBe("print('hi')\n");

    const otherRun = sandbox.execute({ ...program, owner: other.user.tenantId });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await mine.runNext()).toBe(false);
    await runOne(shared);
    expect((await otherRun).stdout).toBe("print('hi')\n");
  });

  it("give a draining node no new work", async () => {
    const name = uniqueName("drain");
    const { agent } = await agentFor(name);
    await setNodeStatus(ctx.services.sql, name, "draining");
    // Other shared nodes of earlier tests are not asked here, so this execution waits for this one.
    const pending = ctx.services.sandbox.execute({ language: "python", code: "print(2)", timeoutMs: 5000 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await agent.runNext()).toBe(false);
    await setNodeStatus(ctx.services.sql, name, "active");
    await runOne(agent);
    expect((await pending).stdout).toBe("print(2)\n");
  });

  it("report a node's failure as the run's", async () => {
    const broken: Sandbox = {
      languages: async () => ["python"],
      execute: async (): Promise<SandboxResult> => {
        throw new Error("docker is gone");
      },
    };
    const { agent } = await agentFor(uniqueName("broken"), { sandbox: broken });
    const failing = ctx.services.sandbox.execute({ language: "python", code: "print(3)", timeoutMs: 5000 });
    const outcome = failing.then(
      () => "passed",
      (err: Error) => err.message,
    );
    await runOne(agent);
    expect(await outcome).toContain("docker is gone");
  });
});

describe("lab nodes over HTTP", () => {
  it("wait for work in a long poll and take it as soon as it is queued", async () => {
    const url = await ctx.app.listen({ host: "127.0.0.1", port: 0 });
    const name = uniqueName("http");
    const { token } = await registerNode(ctx.services.sql, { name });
    const agent = new LabAgent({
      client: new NodeClient(fetchTransport(url, token)),
      sandbox: fakeRun,
      slots: 1,
      version: "test",
      log: quiet,
      claimWaitMs: 5_000,
    });
    await agent.heartbeat();
    try {
      // The node asks first and waits; the execution comes while it waits.
      const took = agent.runNext();
      await new Promise((resolve) => setTimeout(resolve, 300));
      const result = await ctx.services.sandbox.execute({ language: "python", code: "print(4)", timeoutMs: 5000 });
      expect(await took).toBe(true);
      expect(result.stdout).toBe("print(4)\n");
    } finally {
      await setNodeStatus(ctx.services.sql, name, "removed");
    }
  });
});

describe("dispatch tickets", () => {
  it("are good for one node, with its key, for a minute", () => {
    const key = hashNodeToken("ln_secret-token-of-the-node-000000");
    const ticket = makeTicket(key, "local");
    expect(checkTicket(ticket, key, "local")).toBe(true);
    expect(checkTicket(ticket, key, "other")).toBe(false);
    expect(checkTicket(ticket, hashNodeToken("ln_another-token-entirely-0000000"), "local")).toBe(false);
    expect(checkTicket(ticket, key, "local", Date.now() + 61_000)).toBe(false);
    expect(checkTicket(`${ticket}x`, key, "local")).toBe(false);
  });
});

describe("terminals on a node", () => {
  it("open through the node's dispatch server and refuse a wrong ticket", async () => {
    // A stand-in terminal: answers what is typed in capitals.
    const echo: Sandbox = {
      languages: async () => ["python"],
      execute: async () => {
        throw new Error("not used");
      },
      terminal: async (): Promise<TerminalSession> => {
        const listeners: ((chunk: Buffer) => void)[] = [];
        let end: (code: number | null) => void = () => {};
        return {
          input: (data) => listeners.forEach((l) => l(Buffer.from(data.toUpperCase()))),
          onData: (l) => listeners.push(l),
          kill: () => end(null),
          done: new Promise((resolve) => (end = resolve)),
        };
      },
    };
    // A free port first: the node is registered with its address, then its server starts with the token.
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const port = (probe.address() as AddressInfo).port;
    await new Promise((resolve) => probe.close(resolve));
    const name = uniqueName("term");
    const address = `http://127.0.0.1:${port}`;
    const { token } = await registerNode(ctx.services.sql, { name, address });
    const agent = new LabAgent({
      client: new NodeClient(transport(token)),
      sandbox: echo,
      slots: 1,
      version: "test",
      log: quiet,
      claimWaitMs: 0,
    });
    await agent.heartbeat();
    const server = dispatchServer({ sandbox: echo, token, node: () => agent.nodeName, log: quiet });
    await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
    try {
      const session = await ctx.services.sandbox.terminal!({
        language: "python",
        code: "",
        entry: "main.py",
        files: {},
        cols: 80,
        rows: 24,
        maxMs: 60_000,
      });
      const received = new Promise<string>((resolve) => session.onData((chunk) => resolve(chunk.toString())));
      session.input("hello");
      expect(await received).toBe("HELLO");
      session.kill();
      expect(await session.done).toBe(null);

      const intruder = new WebSocket(`ws://127.0.0.1:${port}/v1/terminal`);
      await new Promise((resolve) => intruder.once("open", resolve));
      const request = { language: "python", code: "", entry: "main.py", files: {}, cols: 80, rows: 24, maxMs: 60_000 };
      intruder.send(
        JSON.stringify({ ticket: makeTicket(hashNodeToken("ln_guessed-token-of-someone-000000"), name), request }),
      );
      expect(await new Promise((resolve) => intruder.once("close", (code) => resolve(code)))).toBe(4401);
    } finally {
      server.close();
      await setNodeStatus(ctx.services.sql, name, "removed");
    }
  });
});
