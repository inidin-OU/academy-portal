/** Lab sessions on demand: placed on a lab node, started, kept, saved and stopped by the API. */

import type { Duplex } from "node:stream";
import WebSocket, { createWebSocketStream } from "ws";
import {
  LAB_SESSION_IDLE_MS,
  LAB_SESSION_MAX_MS,
  type EnvResolution,
  type LabActionResult,
  type LabSessionStatus,
  type LabSessionView,
} from "@academy/contracts";
import { noteLabPlaces } from "../billing/plans.js";
import type { Sql } from "../db/client.js";
import { HttpError } from "../errors.js";
import { labTimeOf, timeUsedUp } from "./lab-time.js";
import { makeTicket } from "./dispatch-ticket.js";
import {
  EXEC_ARGV_PROTOCOL,
  GIT_EMAIL_HEADER,
  GIT_NAME_HEADER,
  MODEL_BRIDGE_PROTOCOL,
  SessionExecBody,
  sessionPaths,
  TICKET_HEADER,
} from "./node-protocol.js";
import { NODE_FRESH_SECONDS, poolOf, type LabNodeRow } from "./nodes.js";
import { nodeFetch, nodeSocket } from "./node-tls.js";
import { newPreviewLabel } from "./preview.js";
import { assertSharedPoolAllows, sameFiles, withinLimits, type SessionSpecJson } from "./session-spec.js";
import type { LabStates } from "./states.js";
import type { TerminalSession } from "./sandbox.js";
import type { ExecResult, SessionService } from "./session-host.js";
import { debugIgnored } from "../logging/ignored.js";

interface Logger {
  error(obj: unknown, msg?: string): void;
}

/** A lab session's row. */
export interface SessionRow {
  id: string;
  tenantId: string | null;
  projectId: string;
  userId: string | null;
  accountId: string | null;
  nodeId: string | null;
  image: string;
  spec: SessionSpecJson;
  /** Its host name under the preview domain (ADR 0186). */
  previewHost: string | null;
  status: LabSessionStatus;
  startedAt: Date;
  lastActiveAt: Date;
  stoppedAt: Date | null;
  stopReason: string | null;
  error: string | null;
}

/** The project a session runs, as the routes loaded it (with the person's access checked). */
export interface SessionProject {
  id: string;
  tenantId: string | null;
  files: Record<string, string>;
  resolution: EnvResolution;
}

export { withinLimits } from "./session-spec.js";

const ACTIVE = ["starting", "running", "stopping"] as const;
/**
 * The node version a session with the model bridge needs: the bridge (ADR 0548), and the exec with an argument
 * array (ADR 0558) that the workplace lab's checks and class button run in it.
 */
const BRIDGE_PROTOCOL = Math.max(MODEL_BRIDGE_PROTOCOL, EXEC_ARGV_PROTOCOL);
const ACTION_TIMEOUT_MS = 5 * 60_000;
/** A saved state larger than this stays out of the start (the node's request limit). */
const STATE_INLINE_MAX = 9 * 1024 * 1024;

/** A lab session as the API shows it. */
export const sessionView = (s: SessionRow): LabSessionView => ({
  id: s.id,
  projectId: s.projectId,
  status: s.status,
  startedAt: s.startedAt.toISOString(),
  lastActiveAt: s.lastActiveAt.toISOString(),
  stoppedAt: s.stoppedAt?.toISOString() ?? null,
  stopReason: s.stopReason,
  error: s.error,
});

/**
 * Sessions on demand (ADR 0184): the API places a project's session on a lab node of its pool that
 * has the environment's image, talks to the node's dispatch server, and stops idle sessions with
 * their files saved into the project. The node never holds the only copy.
 */
export class LabSessions {
  constructor(
    private readonly deps: {
      sql: Sql;
      log: Logger;
      enabled: boolean;
      states?: LabStates;
      /** The preview host of a project's next session: its own each time, or the project's with single certificates (ADR 0186 addendum). */
      previewLabel?: (projectId: string) => string;
    },
  ) {}

  /** What else happens when a session is ready and before it stops: Git (ADR 0195) sets up origin and takes back what was pushed. */
  hooks: { started?: (session: SessionRow) => Promise<unknown>; stopping?: (session: SessionRow) => Promise<unknown> } =
    {};

  async current(projectId: string): Promise<SessionRow | undefined> {
    const [s] = await this.deps.sql<SessionRow[]>`
      select * from lab_sessions where project_id = ${projectId} order by started_at desc limit 1
    `;
    return s;
  }

  async active(projectId: string): Promise<SessionRow | undefined> {
    const [s] = await this.deps.sql<
      SessionRow[]
    >`select * from lab_sessions where project_id = ${projectId} and status in ${this.deps.sql(ACTIVE)}`;
    return s;
  }

  private async node(id: string | null): Promise<LabNodeRow> {
    const [node] = id ? await this.deps.sql<LabNodeRow[]>`select * from lab_nodes where id = ${id}` : [];
    if (!node?.address) throw new HttpError(503, "lab_session_node_gone", "the session's lab node is gone");
    return node;
  }

  /** A call to the node's dispatch server, with a ticket only the API can make. */
  private async call<T>(
    node: LabNodeRow,
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body?: unknown,
    timeoutMs = 60_000,
  ): Promise<T> {
    const res = await nodeFetch(node, path, {
      method,
      headers: {
        [TICKET_HEADER]: makeTicket(node.tokenHash, node.name),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`the lab node answered ${res.status}: ${text.slice(0, 300)}`);
    return (text ? JSON.parse(text) : undefined) as T;
  }

  /** The node's answer as bytes (a saved state). */
  private async callBinary(node: LabNodeRow, path: string, body: unknown): Promise<Buffer> {
    const res = await nodeFetch(node, path, {
      method: "POST",
      headers: { [TICKET_HEADER]: makeTicket(node.tokenHash, node.name), "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(180_000),
    });
    if (!res.ok) throw new Error(`the lab node answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return Buffer.from(await res.arrayBuffer());
  }

  /** Refuses a second session of the person's own, unless this one runs apart (a play-through's). */
  private async assertNoneElsewhere(who: { userId: string } | { accountId: string }, apart: boolean): Promise<void> {
    const { sql } = this.deps;
    const mine =
      "userId" in who
        ? await sql<
            { id: string }[]
          >`select id from lab_sessions where user_id = ${who.userId} and status in ${sql(ACTIVE)} and project_id not in (select run_project_id from lab_playthroughs where run_project_id is not null)`
        : await sql<
            { id: string }[]
          >`select id from lab_sessions where account_id = ${who.accountId} and status in ${sql(ACTIVE)} and project_id not in (select run_project_id from lab_playthroughs where run_project_id is not null)`;
    if (mine.length && !apart)
      throw new HttpError(409, "lab_session_elsewhere", "you have a session open in another project; stop it first");
  }

  /**
   * Starts the project's session, or returns the one that runs. One session per person at a time;
   * a play-through run's (ADR 0192) is apart from its starter's own.
   */
  async start(
    project: SessionProject,
    who: { userId: string } | { accountId: string },
    opts: { apart?: boolean; remoteOnly?: boolean } = {},
  ): Promise<SessionRow> {
    const { sql } = this.deps;
    if (!this.deps.enabled) throw new HttpError(503, "lab_sessions_unavailable", "this server runs no lab sessions");
    const running = await this.active(project.id);
    if (running) return running;
    await this.assertNoneElsewhere(who, !!opts.apart);

    // The learner's lab time from the course or class (ADR 0215).
    if (timeUsedUp(await labTimeOf(sql, project.id)))
      throw new HttpError(403, "lab_time_used_up", "your lab time for this course or class is used up");

    const academy = project.resolution.devcontainer.customizations as {
      academy: {
        cpus: number;
        memoryMb: number;
        diskMb: number;
        services: SessionService[];
        actions: Record<string, string>;
        modelBridge?: boolean;
      };
    };
    const spec: SessionSpecJson = { image: project.resolution.image, ...academy.academy };
    const pool = await poolOf(sql, project.tenantId);
    // In the shared pool an organisation's sessions keep to its plan and to the resource classes its
    // administrators allow (ADR 0201); in its own pool the servers are the limit.
    if (project.tenantId && !pool) await assertSharedPoolAllows(sql, project.tenantId, spec);
    const node = await this.place(spec, { pool, tenantId: project.tenantId, remoteOnly: opts.remoteOnly ?? false });

    let session: SessionRow | undefined;
    try {
      [session] = await sql<SessionRow[]>`
        insert into lab_sessions (tenant_id, project_id, user_id, account_id, node_id, image, spec, preview_host)
        values (${project.tenantId}, ${project.id}, ${"userId" in who ? who.userId : null}, ${"accountId" in who ? who.accountId : null}, ${node.id}, ${spec.image}, ${sql.json(spec as never)}, ${(this.deps.previewLabel ?? newPreviewLabel)(project.id)})
        returning *
      `;
    } catch {
      session = undefined;
      // Started at the same moment elsewhere (the unique index): that one is the session.
      const other = await this.active(project.id);
      if (other) return other;
      throw new HttpError(409, "lab_session_starting", "the session is starting; try again");
    }
    if (!session) throw new HttpError(409, "lab_session_starting", "the session is starting; try again");
    if (project.tenantId)
      await noteLabPlaces(sql, project.tenantId).catch((err: unknown) =>
        this.deps.log.error({ err, project: project.id }, "keeping the lab places failed"),
      );
    return this.boot(project, node, spec, session);
  }

  /** Starts a new session's container on its node, its project's latest saved state restored; marks it failed if not. */
  private async boot(
    project: SessionProject,
    node: LabNodeRow,
    spec: SessionSpecJson,
    session: SessionRow,
  ): Promise<SessionRow> {
    const { sql } = this.deps;
    try {
      // The project's latest saved state comes back first: its databases and binary files (ADR 0187).
      const state = await this.deps.states
        ?.latest({ id: project.id, tenantId: project.tenantId })
        .catch((err: unknown) => {
          this.deps.log.error({ err, project: project.id }, "reading the saved state failed");
          return null;
        });
      const restore = state && state.length <= STATE_INLINE_MAX ? { state: state.toString("base64") } : {};
      await this.call(node, "POST", sessionPaths.list, {
        id: session.id,
        image: spec.image,
        cpus: spec.cpus,
        memoryMb: spec.memoryMb,
        diskMb: spec.diskMb,
        services: spec.services,
        files: project.files,
        ...restore,
        ...(spec.modelBridge ? { modelBridge: true } : {}),
      });
      const [started] = await sql<
        SessionRow[]
      >`update lab_sessions set status = 'running', last_active_at = now(), ready_at = now() where id = ${session!.id} returning *`;
      await this.hooks
        .started?.(started!)
        .catch((err: unknown) =>
          this.deps.log.error({ err, session: started!.id }, "setting up the lab session failed"),
        );
      return started!;
    } catch (err) {
      this.deps.log.error({ err, session: session.id }, "lab session start failed");
      await sql`update lab_sessions set status = 'failed', stopped_at = now(), stop_reason = 'failed', error = ${String(err instanceof Error ? err.message : err).slice(0, 500)} where id = ${session.id}`;
      throw new HttpError(502, "lab_session_failed", "the session could not be started");
    }
  }

  /**
   * The node a new session goes to: of its pool, with the environment's image and room, the least busy. A session
   * with the model bridge (ADR 0548) only on a node of BRIDGE_PROTOCOL or later (ADR 0558); with none but older ones
   * that would take it, 503 lab_node_outdated.
   */
  private async place(
    spec: SessionSpecJson,
    where: { pool: string | null; tenantId: string | null; remoteOnly: boolean },
  ): Promise<LabNodeRow> {
    const { sql } = this.deps;
    const fitting = (bridge: boolean) => sql<LabNodeRow[]>`
      select * from lab_nodes
      where status = 'active' and tenant_id is not distinct from ${where.pool} and address is not null
        and last_seen_at > now() - make_interval(secs => ${NODE_FRESH_SECONDS}) and ${spec.image} = any(images)
        and coalesce((capacity->>'hosts')::boolean, false) and coalesce((capacity->>'memFreeMb')::numeric, 0) >= ${spec.memoryMb}
        and (not ${where.remoteOnly} or tunnel_ip is not null)
        and (not ${bridge} or coalesce((capacity->>'protocol')::int, 1) >= ${BRIDGE_PROTOCOL})
      order by coalesce((capacity->>'sessions')::int, 0), (capacity->>'memFreeMb')::numeric desc
      limit 1
    `;
    const [node] = await fitting(!!spec.modelBridge);
    if (node) return node;
    if (spec.modelBridge && (await fitting(false)).length)
      throw new HttpError(
        503,
        "lab_node_outdated",
        "this environment needs a lab node with the model bridge; its nodes need an update first",
      );
    // Counted for the pool's statistics (ADR 0189).
    await sql`insert into lab_start_refusals (pool, tenant_id) values (${where.pool}, ${where.tenantId})`;
    throw new HttpError(503, "lab_sessions_full", "no lab node has room for a session now; try again in a minute");
  }

  async touch(id: string): Promise<void> {
    await this.deps.sql`update lab_sessions set last_active_at = now() where id = ${id} and status = 'running'`;
  }

  /** The node's files of the session, written into the project when they changed. */
  async pull(session: SessionRow): Promise<{ changed: boolean; left: number }> {
    const node = await this.node(session.nodeId);
    const { files } = await this.call<{ files: Record<string, string> }>(node, "GET", sessionPaths.files(session.id));
    const fitted = withinLimits(files);
    const [project] = await this.deps.sql<
      { files: Record<string, string> }[]
    >`select files from lab_projects where id = ${session.projectId}`;
    if (!project || sameFiles(project.files, fitted.files)) return { changed: false, left: fitted.left };
    await this.deps
      .sql`update lab_projects set files = ${this.deps.sql.json(fitted.files)}, revision = revision + 1, updated_at = now() where id = ${session.projectId}`;
    return { changed: true, left: fitted.left };
  }

  /** The editor saved: the session gets the files at once, and loses what was deleted in the editor. */
  async push(projectId: string, files: Record<string, string>): Promise<void> {
    const session = await this.active(projectId);
    if (session?.status !== "running") return;
    const node = await this.node(session.nodeId);
    const now = await this.call<{ files: Record<string, string> }>(node, "GET", sessionPaths.files(session.id));
    const removed = Object.keys(now.files).filter((name) => !(name in files));
    const changed = Object.fromEntries(Object.entries(files).filter(([name, text]) => now.files[name] !== text));
    if (Object.keys(changed).length || removed.length)
      await this.call(node, "PUT", sessionPaths.files(session.id), { files: changed, removed });
    await this.touch(session.id);
  }

  /** Stops the session: its files go back into the project first, then the node throws it away. */
  async stop(session: SessionRow, reason: string): Promise<SessionRow> {
    const { sql } = this.deps;
    const [stopping] = await sql<
      SessionRow[]
    >`update lab_sessions set status = 'stopping' where id = ${session.id} and status = 'running' returning *`;
    if (!stopping) return (await sql<SessionRow[]>`select * from lab_sessions where id = ${session.id}`)[0]!;
    let error: string | null = null;
    try {
      // What was pushed in it goes into its repository first (ADR 0195).
      await this.hooks
        .stopping?.(stopping)
        .catch((err: unknown) =>
          this.deps.log.error({ err, session: stopping.id }, "taking a lab session's pushes failed"),
        );
      // Its data first (databases, binary files), then its text files, then the node throws it away.
      if (this.deps.states) {
        const archive = await this.callBinary(await this.node(stopping.nodeId), sessionPaths.state(stopping.id), {
          services: stopping.spec.services,
        });
        await this.deps.states.saveLatest({ id: stopping.projectId, tenantId: stopping.tenantId }, archive);
      }
      const { left } = await this.pull(stopping);
      if (left) error = `${left} files beyond the project's limits stayed out`;
      await this.call(await this.node(stopping.nodeId), "DELETE", sessionPaths.one(stopping.id));
    } catch (err) {
      error = String(err instanceof Error ? err.message : err).slice(0, 500);
      this.deps.log.error({ err, session: session.id }, "lab session stop failed");
    }
    const [done] = await sql<SessionRow[]>`
      update lab_sessions set status = 'stopped', stopped_at = now(), stop_reason = ${reason}, error = ${error} where id = ${session.id} returning *
    `;
    return done!;
  }

  /** An action's button: the environment's command for that key, run in the session. */
  async action(session: SessionRow, key: string): Promise<LabActionResult> {
    const command = session.spec.actions[key];
    if (!command) throw new HttpError(404, "lab_action_unknown", `this environment has no action ${key}`);
    if (session.status !== "running") throw new HttpError(409, "lab_session_not_running", "start the session first");
    await this.touch(session.id);
    const result = await this.execOn(await this.node(session.nodeId), session, {
      command,
      timeoutMs: ACTION_TIMEOUT_MS,
    });
    await this.touch(session.id);
    return { action: key, ...result };
  }

  /** A command line for sh in the running session, for a milestone's tests (ADR 0190): commands shell by design. */
  async exec(session: SessionRow, command: string, timeoutMs: number): Promise<ExecResult> {
    if (session.status !== "running") throw new HttpError(409, "lab_session_not_running", "start the session first");
    return this.execOn(await this.node(session.nodeId), session, { command, timeoutMs });
  }

  /**
   * A program with its arguments in the running session, with no shell in between (ADR 0558): whatever data is in
   * them stays data. Only a node of EXEC_ARGV_PROTOCOL or later gets it; an older one 503 lab_node_outdated.
   */
  async execArgv(session: SessionRow, argv: readonly string[], timeoutMs: number): Promise<ExecResult> {
    if (session.status !== "running") throw new HttpError(409, "lab_session_not_running", "start the session first");
    const node = await this.node(session.nodeId);
    if ((node.capacity?.protocol ?? 1) < EXEC_ARGV_PROTOCOL)
      throw new HttpError(503, "lab_node_outdated", "the session's lab node needs its update first");
    return this.execOn(node, session, SessionExecBody.parse({ argv, timeoutMs }));
  }

  private async execOn(
    node: LabNodeRow,
    session: SessionRow,
    body: { timeoutMs: number } & ({ command: string } | { argv: string[] }),
  ): Promise<ExecResult> {
    const { result } = await this.call<{ result: ExecResult }>(
      node,
      "POST",
      sessionPaths.exec(session.id),
      body,
      body.timeoutMs + 30_000,
    );
    return result;
  }

  /** Git (ADR 0195): the repository's bundle into the session as origin, with who commits there. */
  async gitIn(session: SessionRow, bundle: Buffer | null, who: { name: string; email: string }): Promise<ExecResult> {
    const node = await this.node(session.nodeId);
    const res = await nodeFetch(node, sessionPaths.gitIn(session.id), {
      method: "POST",
      headers: {
        [TICKET_HEADER]: makeTicket(node.tokenHash, node.name),
        "content-type": "application/octet-stream",
        [GIT_NAME_HEADER]: Buffer.from(who.name).toString("base64url"),
        [GIT_EMAIL_HEADER]: Buffer.from(who.email).toString("base64url"),
      },
      body: new Uint8Array(bundle ?? Buffer.alloc(0)),
      signal: AbortSignal.timeout(180_000),
    });
    if (!res.ok) throw new Error(`the lab node answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return ((await res.json()) as { result: ExecResult }).result;
  }

  /** What was pushed to the session's origin, as a bundle; null when nothing is there. */
  async gitOut(session: SessionRow): Promise<Buffer | null> {
    const node = await this.node(session.nodeId);
    const res = await nodeFetch(node, sessionPaths.gitOut(session.id), {
      method: "POST",
      headers: { [TICKET_HEADER]: makeTicket(node.tokenHash, node.name) },
      signal: AbortSignal.timeout(180_000),
    });
    if (res.status === 204) return null;
    if (!res.ok) throw new Error(`the lab node answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return Buffer.from(await res.arrayBuffer());
  }

  /** The session's data as it is now (its services' dumps and binary files), for a checkpoint (ADR 0190). */
  async stateNow(session: SessionRow): Promise<Buffer> {
    return this.callBinary(await this.node(session.nodeId), sessionPaths.state(session.id), {
      services: session.spec.services,
    });
  }

  /** A shell in the session, bridged over the node's dispatch server. */
  async shell(session: SessionRow, opts: { cols: number; rows: number }): Promise<TerminalSession> {
    const node = await this.node(session.nodeId);
    const { url: shellUrl, options: shellOptions } = nodeSocket(node, sessionPaths.shell(session.id));
    const socket = new WebSocket(shellUrl, shellOptions);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("the lab node did not answer")), 10_000);
      socket.once("open", () => (clearTimeout(timer), resolve()));
      socket.once("error", (err) => (clearTimeout(timer), reject(err)));
    });
    socket.send(JSON.stringify({ ticket: makeTicket(node.tokenHash, node.name), cols: opts.cols, rows: opts.rows }));
    const listeners: ((chunk: Buffer) => void)[] = [];
    let exitCode: number | null = null;
    const ready = new Promise<void>((resolve, reject) => {
      socket.on("message", (data: Buffer, binary: boolean) => {
        if (binary) return listeners.forEach((l) => l(data));
        const frame = (() => {
          try {
            return JSON.parse(data.toString()) as { op?: string; code?: number | null; message?: string };
          } catch {
            return null;
          }
        })();
        if (frame?.op === "ready") resolve();
        else if (frame?.op === "exit") exitCode = frame.code ?? null;
        else if (frame?.op === "error") reject(new Error(frame.message ?? "the lab node refused the shell"));
      });
      socket.once("close", () => reject(new Error("the lab node closed the shell")));
    });
    const done = new Promise<number | null>((resolve) => socket.once("close", () => resolve(exitCode)));
    try {
      await ready;
    } catch (err) {
      socket.terminate();
      throw err;
    }
    return {
      input: (data) => {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ op: "input", data }));
        void this.touch(session.id).catch(
          debugIgnored("labs.session-touch", "a session not touched now is touched with the next input"),
        );
      },
      onData: (listener) => listeners.push(listener),
      kill: () => {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ op: "kill" }));
        setTimeout(() => socket.terminate(), 2_000).unref();
      },
      done,
    };
  }

  /** A raw connection to a port in the session, for its preview (ADR 0186). */
  async tunnel(session: SessionRow, port: number): Promise<Duplex> {
    const node = await this.node(session.nodeId);
    const { url, options } = nodeSocket(node, `${sessionPaths.tunnel(session.id)}?port=${port}`);
    const ws = new WebSocket(url, { ...options, headers: { [TICKET_HEADER]: makeTicket(node.tokenHash, node.name) } });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("the lab node did not answer")), 10_000);
      ws.once("open", () => (clearTimeout(timer), resolve()));
      ws.once("error", (err) => (clearTimeout(timer), reject(err)));
    });
    return createWebSocketStream(ws);
  }

  /** Stops sessions left idle or running too long; marks those whose node went away. */
  async sweep(): Promise<void> {
    const { sql } = this.deps;
    const idle = await sql<SessionRow[]>`
      select * from lab_sessions where status = 'running'
        and (last_active_at < now() - make_interval(secs => ${LAB_SESSION_IDLE_MS / 1000}) or started_at < now() - make_interval(secs => ${LAB_SESSION_MAX_MS / 1000}))
    `;
    for (const s of idle) {
      const reason = s.startedAt.getTime() < Date.now() - LAB_SESSION_MAX_MS ? "time" : "idle";
      await this.stop(s, reason).catch((err: unknown) =>
        this.deps.log.error({ err, session: s.id }, "stopping an idle lab session failed"),
      );
    }
    // A learner whose lab time ran out: the session ends, saved like any other (ADR 0215).
    const running = await sql<
      SessionRow[]
    >`select * from lab_sessions where status = 'running' and ready_at is not null`;
    for (const s of running) {
      if (!timeUsedUp(await labTimeOf(sql, s.projectId))) continue;
      await this.stop(s, "lab_time").catch((err: unknown) =>
        this.deps.log.error({ err, session: s.id }, "stopping a lab session at its lab time failed"),
      );
    }
    // A node that stopped reporting took its sessions with it: their files are what the project last got.
    await sql`
      update lab_sessions s set status = 'stopped', stopped_at = now(), stop_reason = 'node_lost', error = 'the lab node stopped reporting; the files are as last saved'
      from lab_nodes n
      where s.node_id = n.id and s.status in ${sql(ACTIVE)} and n.last_seen_at < now() - make_interval(secs => ${NODE_FRESH_SECONDS * 4})
    `;
  }
}
