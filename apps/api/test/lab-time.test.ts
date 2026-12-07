import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { Duplex } from "node:stream";
import type { AddressInfo, Server } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CreateEnvironmentRequest,
  type AuthResponse,
  type EnvironmentView,
  type LabProject,
  type LabTask,
  type LabTimeView,
} from "@academy/contracts";
import { hashPassword } from "../src/auth/passwords.js";
import { clearLimit } from "../src/auth/ratelimit.js";
import { loadConfig } from "../src/config.js";
import { LabAgent } from "./lab-node/agent.js";
import { NodeClient, type Transport } from "./lab-node/client.js";
import { dispatchServer } from "./lab-node/dispatch.js";
import { createEnvironment, environmentView } from "../src/labs/environments/store.js";
import {
  claimExec,
  forgetExternalLearners,
  queueExec,
  registerNode,
  setNodeStatus,
  type LabNodeRow,
} from "../src/labs/nodes.js";
import type { Sandbox, TerminalSession } from "../src/labs/sandbox.js";
import type { ExecResult, SessionHost, SessionSpec } from "../src/labs/session-host.js";
import { addUser, bearer, consoleStandIn, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  // LAB_EXTERNAL_LEARNERS=auto, as on the server: free learners once a remote node is up (ADR 0215).
  ctx = await createTestApp(
    {
      labs: { ...loadConfig().labs, workers: 0, externalLearners: "auto" },
    },
    { nodes: true },
  );
}, 60_000);
afterAll(() => ctx.close());

/** Sessions as folders in memory, one host per node. */
class MemoryHost implements SessionHost {
  sessions = new Map<string, Record<string, string>>();
  async start(spec: SessionSpec) {
    this.sessions.set(spec.id, { ...spec.files });
  }
  async stop(id: string) {
    this.sessions.delete(id);
  }
  async exec(): Promise<ExecResult> {
    return { exitCode: 0, stdout: "", stderr: "", durationMs: 1, timedOut: false };
  }
  async shell(): Promise<TerminalSession> {
    throw new Error("no shell here");
  }
  async readFiles(id: string) {
    return { ...this.sessions.get(id) };
  }
  async writeFiles() {}
  async list() {
    return [...this.sessions.keys()];
  }
  async tunnel(): Promise<Duplex> {
    throw new Error("no preview here");
  }
  async saveState() {
    return Buffer.from("nothing");
  }
}

const quiet = { info: () => {}, error: () => {} };
const sandbox: Sandbox = {
  languages: async () => ["php"],
  execute: async () => {
    throw new Error("not used");
  },
};
const transport =
  (token: string): Transport =>
  async (method, path, body) => {
    const res = await ctx.app.inject({ method, url: path, headers: bearer(token), payload: body as object });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };

/** A platform account; `author`: one of the lab's reference authors, whom the console appoints (ADR 0450). */
async function accountSession(author = false): Promise<{ token: string; id: string }> {
  const email = `acc-${randomBytes(4).toString("hex")}@lab-time.test`;
  const password = "Platform pass phrase 7!";
  const [a] = await ctx.services.sql<{ id: string }[]>`
    insert into accounts (email, name, password_hash, email_verified_at) values (${email}, 'Ada Account', ${await hashPassword(password)}, now()) returning id
  `;
  await clearLimit(ctx.services.redis, "login-ip:127.0.0.1");
  const token = (
    (
      await ctx.app.inject({ method: "POST", url: "/v1/auth/login", payload: { email, password } })
    ).json() as AuthResponse
  ).token;
  // Appointed after signing in: the second step the console asks for would ask for a code here.
  if (author) await consoleStandIn(ctx).referenceAuthor(a!.id, true);
  return { token, id: a!.id };
}

/** A node with the environment's image and a dispatch server; remote ones have a tunnel address. */
async function nodeWith(image: string, opts: { remote?: boolean; tenantId?: string } = {}) {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const port = (probe.address() as AddressInfo).port;
  await new Promise((resolve) => probe.close(resolve));
  const host = new MemoryHost();
  const name = `${opts.remote ? "remote" : "local"}-${randomBytes(3).toString("hex")}`;
  const { node, token } = await registerNode(ctx.services.sql, {
    name,
    address: `http://127.0.0.1:${port}`,
    tenantId: opts.tenantId ?? null,
  });
  if (opts.remote)
    await ctx.services
      .sql`update lab_nodes set tunnel_ip = (select coalesce(max(tunnel_ip) + 1, '10.77.1.2'::inet) from lab_nodes where tunnel_ip << '10.77.0.0/16') where id = ${node.id}`;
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
  const beat = () =>
    client.heartbeat({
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
  await beat();
  const server: Server = dispatchServer({ sandbox, sessions: host, token, node: () => agent.nodeName, log: quiet });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    name,
    host,
    beat,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      await setNodeStatus(ctx.services.sql, name, "removed");
    },
  };
}

async function readyEnvironment(): Promise<EnvironmentView> {
  const env = await platformEnvironment({
    key: `php-time-${randomBytes(3).toString("hex")}`,
    title: "PHP Web",
    spec: { base: "php-8.4", blocks: ["sqlite"], preview: { kind: "web-http" } },
  });
  await ctx.services.sql`update lab_environment_images set status = 'ready' where hash = ${env.latest.resolution.hash}`;
  return env;
}

const versionOf = async (envId: string) =>
  (
    await ctx.services.sql<
      { id: string }[]
    >`select id from lab_environment_versions where environment_id = ${envId} order by version desc limit 1`
  )[0]!.id;

/** A platform lab environment, written the way the admin console writes it (ADR 0183). */
async function platformEnvironment(input: object): Promise<EnvironmentView> {
  const id = await createEnvironment(
    ctx.services.sql,
    { tenantId: null, ...CreateEnvironmentRequest.parse(input) },
    null,
  );
  return environmentView(ctx.services.sql, id);
}

describe("the extended lab", () => {
  it("belongs to courses: free learners have it in a course's project, only on a remote node, for the course's time", async () => {
    const sql = ctx.services.sql;
    const team = (await accountSession(true)).token;
    const env = await readyEnvironment();
    const { token: learner, id: accountId } = await accountSession();
    const call = (token: string, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
      ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

    // Only those who prepare courses make projects in an environment.
    expect(
      (
        await call(learner, "POST", "/v1/lab-projects", { title: "Mine", language: "php", environmentId: env.id })
      ).json().error,
    ).toBe("lab_environment_course_only");
    expect(
      (await call(team, "POST", "/v1/lab-projects", { title: "Prepared", language: "php", environmentId: env.id }))
        .statusCode,
    ).toBe(201);

    // A learner's projects, one of a course, made the way a course gives them.
    const owner = await signup(ctx.app);
    const { course } = await draftCourse(ctx.app, owner.token, "PHP Projekt");
    const version = await versionOf(env.id);
    const [loose] = await sql<
      { id: string }[]
    >`insert into lab_projects (account_id, title, language, files, environment_version_id) values (${accountId}, 'Loose', 'php', '{}', ${version}) returning id`;
    const [ofCourse] = await sql<
      { id: string }[]
    >`insert into lab_projects (account_id, title, language, files, environment_version_id, course_id) values (${accountId}, 'Shop', 'php', '{}', ${version}, ${course.id}) returning id`;

    // While code runs only on the platform's server, free learners run none. A remote node of the
    // shared pool that an earlier file in this worker left up would say otherwise (run 9623): this
    // case starts from none.
    await sql`update lab_nodes set status = 'removed' where tenant_id is null and tunnel_ip is not null and status <> 'removed'`;
    const local = await nodeWith(env.latest.resolution.image);
    forgetExternalLearners();
    expect((await call(learner, "POST", `/v1/lab-projects/${ofCourse!.id}/session`)).json().error).toBe(
      "lab_external_learners",
    );

    const remote = await nodeWith(env.latest.resolution.image, { remote: true });
    forgetExternalLearners();
    try {
      expect((await call(owner.token, "GET", "/v1/labs/runtime")).json().externalLearners).toBe(true);
      expect((await call(learner, "POST", `/v1/lab-projects/${loose!.id}/session`)).json().error).toBe(
        "lab_sessions_course_only",
      );

      // The course plans 20 and 25 minutes; the course team sets that, not the learner.
      const milestones = [
        { key: "one", title: "Eins", minutes: 20 },
        { key: "two", title: "Zwei", minutes: 25 },
      ];
      expect(
        (await call(learner, "PUT", `/v1/lab-projects/${ofCourse!.id}/milestones`, { milestones })).json().error,
      ).toBe("lab_milestones_from_course");
      await sql`insert into lab_project_milestones (project_id, key, position, title, minutes) values (${ofCourse!.id}, 'one', 0, 'Eins', 20), (${ofCourse!.id}, 'two', 1, 'Zwei', 25)`;

      const started = await call(learner, "POST", `/v1/lab-projects/${ofCourse!.id}/session`);
      expect(started.statusCode, started.body).toBe(200);
      const { session, labTime } = started.json() as { session: { id: string }; labTime: LabTimeView };
      expect(labTime).toEqual({ allowedMinutes: 75, usedMinutes: 0, source: "course" });
      // On the remote node, never on the platform's own.
      expect(remote.host.sessions.has(session.id)).toBe(true);
      expect(local.host.sessions.has(session.id)).toBe(false);
      await call(learner, "DELETE", `/v1/lab-projects/${ofCourse!.id}/session`);

      // 80 minutes used: no new session.
      await sql`update lab_sessions set ready_at = now() - interval '80 minutes', stopped_at = now() where id = ${session.id}`;
      const read = (await call(learner, "GET", `/v1/lab-projects/${ofCourse!.id}/session`)).json()
        .labTime as LabTimeView;
      expect(read.usedMinutes).toBeGreaterThanOrEqual(79);
      expect((await call(learner, "POST", `/v1/lab-projects/${ofCourse!.id}/session`)).json().error).toBe(
        "lab_time_used_up",
      );
    } finally {
      await local.close();
      await remote.close();
      forgetExternalLearners();
    }
  });

  it("gives a class's participants the hours its trainers set, and ends a session when they are used", async () => {
    const sql = ctx.services.sql;
    const env = await readyEnvironment();
    const trainer = await signup(ctx.app);
    const learner = await addUser(ctx.app, trainer, "student");
    const call = (token: string, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
      ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
    const klass = (
      await call(trainer.token, "POST", "/v1/classes", { name: `Lab ${randomBytes(2).toString("hex")}` })
    ).json().class;
    await call(trainer.token, "POST", `/v1/classes/${klass.id}/members`, { userIds: [learner.user.id] });

    expect((await call(trainer.token, "GET", `/v1/classes/${klass.id}/lab-settings`)).json().settings).toEqual({
      hoursPerLearner: null,
      aiSessionEur: null,
      aiDayEur: null,
    });
    expect(
      (await call(learner.token, "PUT", `/v1/classes/${klass.id}/lab-settings`, { hoursPerLearner: 10 })).statusCode,
    ).toBe(403);
    const set = await call(trainer.token, "PUT", `/v1/classes/${klass.id}/lab-settings`, { hoursPerLearner: 1 });
    expect(set.statusCode, set.body).toBe(200);
    expect(set.json().settings).toEqual({ hoursPerLearner: 1, aiSessionEur: null, aiDayEur: null });

    const task = (
      await call(trainer.token, "POST", `/v1/classes/${klass.id}/lab-tasks`, { title: "Rezepte", language: "php" })
    ).json().task as LabTask;
    const copy = (await call(learner.token, "POST", `/v1/lab-tasks/${task.id}/project`)).json().project as LabProject;
    await sql`update lab_projects set environment_version_id = ${await versionOf(env.id)} where id = ${copy.id}`;

    const node = await nodeWith(env.latest.resolution.image, { tenantId: trainer.user.tenantId });
    try {
      const started = await call(learner.token, "POST", `/v1/lab-projects/${copy.id}/session`);
      expect(started.statusCode, started.body).toBe(200);
      expect(started.json().labTime).toEqual({ allowedMinutes: 60, usedMinutes: 0, source: "class" });
      const sessionId: string = started.json().session.id;

      // An hour later the sweep ends it, saved like any other.
      await sql`update lab_sessions set ready_at = now() - interval '61 minutes', last_active_at = now() where id = ${sessionId}`;
      await node.beat();
      await ctx.services.labSessions.sweep();
      const [after] = await sql<
        { status: string; stopReason: string | null }[]
      >`select status, stop_reason from lab_sessions where id = ${sessionId}`;
      expect(after).toEqual({ status: "stopped", stopReason: "lab_time" });
      expect((await call(learner.token, "POST", `/v1/lab-projects/${copy.id}/session`)).json().error).toBe(
        "lab_time_used_up",
      );

      // Without hours the class has no limit.
      await call(trainer.token, "PUT", `/v1/classes/${klass.id}/lab-settings`, { hoursPerLearner: null });
      expect((await call(learner.token, "GET", `/v1/lab-projects/${copy.id}/session`)).json().labTime).toMatchObject({
        allowedMinutes: null,
        source: null,
      });
    } finally {
      await node.close();
    }
  });
});

describe("free learners' code", () => {
  it("is taken only by remote nodes", async () => {
    const owner = await signup(ctx.app);
    const pool = owner.user.tenantId;
    const sql = ctx.services.sql;
    const beat = {
      version: "test",
      languages: ["python"],
      capacity: { cpus: 2, memTotalMb: 4000, memFreeMb: 3000, load1: 0, running: 0, slots: 2 },
    };
    const local = await registerNode(sql, { name: `ex-local-${randomBytes(3).toString("hex")}`, tenantId: pool });
    const remote = await registerNode(sql, { name: `ex-remote-${randomBytes(3).toString("hex")}`, tenantId: pool });
    // The next free tunnel address, not a random one that may be taken (ADR 0518).
    await sql`update lab_nodes set tunnel_ip = (select coalesce(max(tunnel_ip) + 1, '10.78.1.2'::inet) from lab_nodes where tunnel_ip << '10.78.0.0/16') where id = ${remote.node.id}`;
    for (const t of [local.token, remote.token]) await new NodeClient(transport(t)).heartbeat(beat);
    const row = async (id: string) => (await sql<LabNodeRow[]>`select * from lab_nodes where id = ${id}`)[0]!;
    try {
      const id = await queueExec(sql, pool, {
        language: "python",
        code: "print(1)",
        timeoutMs: 5000,
        remoteOnly: true,
      });
      expect(await claimExec(sql, await row(local.node.id))).toBeUndefined();
      expect((await claimExec(sql, await row(remote.node.id)))?.id).toBe(id);
      // Everyone else's goes to either.
      const other = await queueExec(sql, pool, { language: "python", code: "print(2)", timeoutMs: 5000 });
      expect((await claimExec(sql, await row(local.node.id)))?.id).toBe(other);
    } finally {
      for (const n of [local.node.name, remote.node.name]) await setNodeStatus(sql, n, "removed");
    }
  });
});
