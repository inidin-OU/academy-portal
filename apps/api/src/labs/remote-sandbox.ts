// The remote sandbox: a lab run handed to a lab node through the database, waited for and its row removed.
import WebSocket from "ws";
import { nodeSocket } from "./node-tls.js";
import type { LabLanguage } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import { makeTicket } from "./dispatch-ticket.js";
import { poolLanguages, poolOf, queueExec, sweepExecs, terminalNode, type ExecRow } from "./nodes.js";
import type { Sandbox, SandboxRequest, SandboxResult, TerminalRequest, TerminalSession } from "./sandbox.js";
import { warnIgnored } from "../logging/ignored.js";

/** How long an execution may wait for a node before the run counts as failed (and is retried). */
const QUEUE_WAIT_MS = 60_000;
/** On top of the run's own time limit: starting the container, packing the results, reporting them. */
const RUN_GRACE_MS = 60_000;
const POLL_MS = 250;

/**
 * The sandbox of the API when code runs on lab nodes (ADR 0182): each execution is queued for the
 * nodes of its pool and the result read back; a terminal is opened on a node's dispatch server and
 * bridged. The API compares outputs and grades as before, outside the nodes.
 */
export class RemoteSandbox implements Sandbox {
  private cache: { at: number; languages: LabLanguage[] } | null = null;
  private lastSweep = 0;

  constructor(private readonly deps: { sql: Sql; pollMs?: number; queueWaitMs?: number }) {}

  /** Languages the shared pool's nodes run now; checked every ten seconds. */
  async languages(): Promise<LabLanguage[]> {
    if (this.cache && Date.now() - this.cache.at < 10_000) return this.cache.languages;
    const languages = await poolLanguages(this.deps.sql, null);
    this.cache = { at: Date.now(), languages };
    return languages;
  }

  async execute(req: SandboxRequest): Promise<SandboxResult> {
    const { sql } = this.deps;
    if (Date.now() - this.lastSweep > 600_000) {
      this.lastSweep = Date.now();
      void sweepExecs(sql).catch(
        warnIgnored("labs.exec-sweep", "the sweep of old remote runs failed: the next one tries again"),
      );
    }
    const pool = await poolOf(sql, req.owner);
    const id = await queueExec(sql, pool, req);
    const queuedUntil = Date.now() + (this.deps.queueWaitMs ?? QUEUE_WAIT_MS);
    let runningUntil = Infinity;
    try {
      for (;;) {
        const [row] = await sql<
          Pick<ExecRow, "status" | "result" | "error">[]
        >`select status, result, error from lab_execs where id = ${id}`;
        if (!row) throw new Error("the execution disappeared");
        if (row.status === "done") return row.result!;
        if (row.status === "failed") throw new Error(`the lab node failed: ${row.error ?? "unknown"}`);
        if (row.status === "running" && runningUntil === Infinity)
          runningUntil = Date.now() + req.timeoutMs + RUN_GRACE_MS;
        if (row.status === "queued" && Date.now() > queuedUntil) throw new Error("no lab node took the run in time");
        if (Date.now() > runningUntil) throw new Error("the lab node did not report back in time");
        await new Promise((resolve) => setTimeout(resolve, this.deps.pollMs ?? POLL_MS));
      }
    } finally {
      await sql`delete from lab_execs where id = ${id}`.catch(
        warnIgnored("labs.exec-remove", "a finished remote run's row couldn't be removed: the sweep takes it"),
      );
    }
  }

  /** A terminal on an up node of the pool, bridged over its dispatch server's WebSocket. */
  async terminal(req: TerminalRequest): Promise<TerminalSession> {
    const pool = await poolOf(this.deps.sql, req.owner);
    const node = await terminalNode(this.deps.sql, pool, req.language, req.remoteOnly);
    if (!node) throw new Error("no lab node can open a terminal now");
    const { owner: _owner, remoteOnly: _remoteOnly, ...request } = req;
    const { url, options } = nodeSocket(node, "/v1/terminal");
    const socket = new WebSocket(url, options);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("the lab node did not answer")), 10_000);
      socket.once("open", () => {
        clearTimeout(timer);
        resolve();
      });
      socket.once("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
    socket.send(JSON.stringify({ ticket: makeTicket(node.tokenHash, node.name), request }));
    const listeners: ((chunk: Buffer) => void)[] = [];
    let exitCode: number | null = null;
    const ready = new Promise<void>((resolve, reject) => {
      socket.on("message", (data: Buffer, binary: boolean) => {
        if (binary) return listeners.forEach((l) => l(data));
        const frame = safeJson(data.toString()) as { op?: string; code?: number | null; message?: string } | null;
        if (frame?.op === "ready") resolve();
        else if (frame?.op === "exit") exitCode = frame.code ?? null;
        else if (frame?.op === "error") reject(new Error(frame.message ?? "the lab node refused the terminal"));
      });
      socket.once("close", () => reject(new Error("the lab node closed the terminal")));
    });
    const done = new Promise<number | null>((resolve) => {
      socket.once("close", () => resolve(exitCode));
      socket.once("error", () => resolve(exitCode));
    });
    try {
      await ready;
    } catch (err) {
      socket.terminate();
      throw err;
    }
    return {
      input: (data) => {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ op: "input", data }));
      },
      onData: (listener) => listeners.push(listener),
      kill: () => {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ op: "kill" }));
        setTimeout(() => socket.terminate(), 2_000).unref();
      },
      done,
    };
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
