/** The lab terminal: an interactive terminal for a lab project over a WebSocket. */
import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
import type { z } from "zod";
import {
  LAB_TERMINAL_IDLE_MS,
  LAB_TERMINAL_MAX_MS,
  LabTerminalAuthFrame,
  LabTerminalInputFrame,
  type LabTerminalServerFrame,
} from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import type { Claims } from "../../auth/plugin.js";
import { socketClaims, type SocketAuth, type SocketAuthDeps } from "../../auth/socket-auth.js";
import type { Config } from "../../config.js";
import type { Sandbox, TerminalSession } from "../../labs/sandbox.js";
import { enqueueRun, labGate } from "./routes.js";
import { labActor, loadProject, programOf } from "./projects.js";

const AUTH_TIMEOUT_MS = 5_000;
/** A terminal that prints more than this is ended (an endless loop printing). */
const OUTPUT_LIMIT = 2 * 2 ** 20;

/**
 * An interactive terminal for a lab project (ADR 0107): the program runs in a container of its own
 * under gVisor, with a terminal, for at most ten minutes and three without input. One per person.
 */
export async function labTerminalRoutes(
  app: FastifyInstance,
  {
    sql,
    config,
    sandbox,
    redis,
    apiUrl,
    cellId,
  }: { sql: Sql; config: Config; sandbox: Sandbox } & Omit<SocketAuthDeps, "sql">,
) {
  const deps: SocketAuthDeps = { sql, redis, apiUrl, cellId };
  const open = new Map<string, TerminalSession>();

  app.get("/v1/lab-terminal", { websocket: true }, (socket: WebSocket, req) => {
    const send = (frame: LabTerminalServerFrame) =>
      socket.readyState === socket.OPEN && socket.send(JSON.stringify(frame));
    const fail = (code: string, message: string) => {
      send({ op: "error", code, message });
      socket.close(4400, code);
    };
    const timer = setTimeout(() => socket.close(4401, "authentication timeout"), AUTH_TIMEOUT_MS);

    socket.once("message", async (data: Buffer, isBinary: boolean) => {
      clearTimeout(timer);
      try {
        const frame = isBinary ? undefined : LabTerminalAuthFrame.safeParse(JSON.parse(data.toString())).data;
        if (!frame) return socket.close(4401, "send an auth frame first");
        // The web app's session, or the learning app's token for the organisation with a proof of its key (ADR 0388).
        const auth = await socketClaims(app, req, frame, deps, { path: "/v1/lab-terminal", scope: "learn:write" });
        if (!auth.ok) return socket.close(4401, auth.reason);
        const claims: Claims = auth.claims;
        if (claims.kind === "account" || !claims.tid)
          return fail("lab_external_learners", "running code isn't available for free learners yet");
        if (!sandbox.terminal) return fail("lab_terminal_unavailable", "this server has no terminals for the lab");
        if (open.has(claims.sub)) return fail("lab_terminal_open", "you have a terminal open already");

        await runTerminal({ app, sql, config, sandbox, open, socket, send, claims, frame, auth });
      } catch (err) {
        if (err instanceof HttpError) return fail(err.code, err.message);
        app.log.error({ err }, "lab terminal failed");
        fail("lab_terminal_failed", "the terminal could not be started");
      }
    });
  });
}

/** What a started terminal needs: the services, the socket, and the person it was opened for. */
type TerminalRun = {
  app: FastifyInstance;
  sql: Sql;
  config: Config;
  sandbox: Sandbox;
  open: Map<string, TerminalSession>;
  socket: WebSocket;
  send: (frame: LabTerminalServerFrame) => false | void;
  claims: Claims;
  frame: z.infer<typeof LabTerminalAuthFrame>;
  auth: Extract<SocketAuth, { ok: true }>;
};

/**
 * Runs the terminal once the person is let in: queues the run, starts the session, passes input and output
 * until it ends (done, idle, timed out, too much output, closed), then records the run.
 */
async function runTerminal({ app, sql, config, sandbox, open, socket, send, claims, frame, auth }: TerminalRun) {
  const actor = await labActor(sql, claims);
  const gate = await labGate(config, sandbox, sql);
  const started = Date.now();
  const { program, runId } = await withTenant(sql, { tenantId: claims.tid }, async (tx) => {
    const project = (await loadProject(tx, actor, frame.projectId, true)).row;
    const program = programOf(project.language, project.files);
    const run = await enqueueRun(tx, claims, gate, {
      ...program,
      projectId: project.id,
      taskId: project.taskId ?? undefined,
      mode: "run",
      terminal: true,
    });
    return { program, runId: run.id };
  });

  // Free learners' terminals only on remote nodes (ADR 0215); enqueueRun let them in only once one is up.
  const remoteOnly = config.labs.externalLearners === "auto" && actor.kind === "user" && actor.external;
  const session = await sandbox.terminal!({
    ...program,
    cols: frame.cols,
    rows: frame.rows,
    maxMs: LAB_TERMINAL_MAX_MS,
    owner: claims.tid,
    remoteOnly,
  });
  open.set(claims.sub, session);
  let reason: "done" | "timeout" | "idle" | "output" | "closed" = "done";
  const stop = (why: typeof reason) => {
    reason = why;
    session.kill();
  };
  let idle = setTimeout(() => stop("idle"), LAB_TERMINAL_IDLE_MS);
  const limit = setTimeout(() => stop("timeout"), LAB_TERMINAL_MAX_MS + 5_000);
  let sent = 0;
  session.onData((chunk) => {
    sent += chunk.length;
    if (sent > OUTPUT_LIMIT) return stop("output");
    if (socket.readyState === socket.OPEN) socket.send(chunk, { binary: true });
  });
  socket.on("message", (msg: Buffer, binary: boolean) => {
    const input = binary ? undefined : LabTerminalInputFrame.safeParse(safeJson(msg.toString())).data;
    if (!input) return;
    clearTimeout(idle);
    idle = setTimeout(() => stop("idle"), LAB_TERMINAL_IDLE_MS);
    session.input(input.data);
  });
  socket.on("close", () => stop("closed"));
  // A terminal ends with its session (revoked, locked out), not only at its time limit.
  const stopWatching = auth.watch(() => stop("closed"));
  socket.once("close", stopWatching);
  send({ op: "ready" });

  const code = await session.done;
  clearTimeout(idle);
  clearTimeout(limit);
  open.delete(claims.sub);
  send({ op: "exit", code, reason });
  if (socket.readyState === socket.OPEN) socket.close(1000, reason);
  await withTenant(
    sql,
    { tenantId: claims.tid },
    (tx) => tx`
      update lab_runs set finished_at = now(), result = ${tx.json({ stdout: "", stderr: "", exitCode: code, timedOut: reason === "timeout", durationMs: Date.now() - started, tests: [], terminal: true } as never)}
      where id = ${runId}
    `,
  ).catch((err: unknown) => app.log.error({ err }, "lab terminal record failed"));
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
