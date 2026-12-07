/*
 * A stand-in for a lab node in the API's tests: the node's dispatch server (src/agent/dispatch.ts) of Academy-lab-node (ADR 0497), with the
 * portal's copy of the protocol.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { pipeline } from "node:stream";
import { createWebSocketStream, WebSocketServer, type WebSocket } from "ws";
import type { LabLanguage } from "@academy/contracts";
import { checkTicket, hashNodeToken } from "../../src/labs/dispatch-ticket.js";
import {
  nodePaths,
  SessionExecBody,
  SessionFilesBody,
  SessionShellFrame,
  SessionStartBody,
  SessionStateBody,
  TerminalNodeFrame,
  TerminalOpenFrame,
  TICKET_HEADER,
  GIT_BUNDLE_LIMIT,
  GIT_EMAIL_HEADER,
  GIT_NAME_HEADER,
} from "../../src/labs/node-protocol.js";
import type { Sandbox, TerminalSession } from "../../src/labs/sandbox.js";
import type { SessionHost } from "../../src/labs/session-host.js";

interface Logger {
  error(obj: unknown, msg?: string): void;
}

const OPEN_TIMEOUT_MS = 5_000;
const BODY_LIMIT = 16 * 1024 * 1024;
const SESSION_PATH = /^\/v1\/sessions\/([0-9a-f-]{36})(\/files|\/exec|\/shell|\/tunnel|\/state|\/git-in|\/git-out)?$/;

/**
 * The node's dispatch server (ADR 0182, 0184): the API opens terminals and runs sessions here, with
 * tickets only it can make from the node's token. It listens on the loopback or the tunnel's
 * address, never in public; in the private network (ADR 0213, private-network addendum) on the node's
 * address with TLS 1.3 and the certificate the API pinned when the node joined.
 */
export function dispatchServer(deps: {
  sandbox: Sandbox;
  sessions?: SessionHost;
  token: string;
  /** The node's name as the API knows it (from its heartbeat). */
  node: () => string | null;
  log: Logger;
  onBusy?: (delta: 1 | -1) => void;
  /** The dispatch server's certificate and key (PEM): HTTPS instead of HTTP. */
  tls?: { cert: string; key: string } | null;
}): Server {
  const key = hashNodeToken(deps.token);
  const valid = (ticket: string | undefined) => {
    const node = deps.node();
    return !!ticket && !!node && checkTicket(ticket, key, node);
  };

  const handler = (req: IncomingMessage, res: ServerResponse) => {
    void handle(req, res).catch((err: unknown) => {
      deps.log.error({ err }, "session request failed on the node");
      if (!res.headersSent) send(res, 500, { error: err instanceof Error ? err.message : "failed" });
    });
  };
  // An https server takes requests and upgrades as an http one does.
  const server: Server = deps.tls
    ? (createHttpsServer(
        { cert: deps.tls.cert, key: deps.tls.key, minVersion: "TLSv1.3" },
        handler,
      ) as unknown as Server)
    : createServer(handler);

  async function handle(req: IncomingMessage, res: ServerResponse) {
    if (!valid(req.headers[TICKET_HEADER] as string | undefined)) return send(res, 401, { error: "invalid ticket" });
    const host = deps.sessions;
    if (!host) return send(res, 404, { error: "this node runs no sessions" });
    const url = new URL(req.url ?? "/", "http://node");
    if (url.pathname === "/v1/sessions" && req.method === "GET") return send(res, 200, { sessions: await host.list() });
    if (url.pathname === "/v1/sessions" && req.method === "POST") {
      const { state, ...spec } = SessionStartBody.parse(await body(req));
      await host.start({ ...spec, ...(state ? { state: Buffer.from(state, "base64") } : {}) });
      return send(res, 201, { id: spec.id });
    }
    const match = SESSION_PATH.exec(url.pathname);
    if (!match) return send(res, 404, { error: "not found" });
    const [, id, part] = match;
    if (!part && req.method === "DELETE") {
      await host.stop(id!);
      return send(res, 204);
    }
    if (part === "/files" && req.method === "GET") return send(res, 200, { files: await host.readFiles(id!) });
    if (part === "/files" && req.method === "PUT") {
      const { files, removed } = SessionFilesBody.parse(await body(req));
      await host.writeFiles(id!, files, removed);
      return send(res, 204);
    }
    if (part === "/state" && req.method === "POST") {
      const { services } = SessionStateBody.parse(await body(req));
      const state = await host.saveState(id!, services);
      res.writeHead(200, { "content-type": "application/octet-stream", "content-length": state.length });
      return res.end(state);
    }
    // Git in the session (ADR 0195): the bundle comes as the body, who commits in the headers.
    if (part === "/git-in" && req.method === "POST") {
      if (!host.gitIn) return send(res, 404, { error: "this node has no Git in sessions" });
      const bundle = await raw(req, GIT_BUNDLE_LIMIT);
      const header = (name: string) =>
        Buffer.from(String(req.headers[name] ?? ""), "base64url")
          .toString("utf8")
          .slice(0, 200);
      return send(res, 200, {
        result: await host.gitIn(id!, bundle.length ? bundle : null, {
          name: header(GIT_NAME_HEADER) || "Learner",
          email: header(GIT_EMAIL_HEADER) || "learner@users.academy",
        }),
      });
    }
    if (part === "/git-out" && req.method === "POST") {
      if (!host.gitOut) return send(res, 404, { error: "this node has no Git in sessions" });
      const bundle = await host.gitOut(id!);
      if (!bundle) return send(res, 204);
      res.writeHead(200, { "content-type": "application/octet-stream", "content-length": bundle.length });
      return res.end(bundle);
    }
    if (part === "/exec" && req.method === "POST") {
      // A command line goes to sh; an argument array (ADR 0558) to the program itself, with no shell in between.
      const parsed = SessionExecBody.safeParse(await body(req));
      if (!parsed.success) return send(res, 400, { error: "not an exec this node runs" });
      const exec = parsed.data;
      if (!("argv" in exec)) return send(res, 200, { result: await host.exec(id!, exec.command, exec.timeoutMs) });
      if (!host.execArgv) return send(res, 400, { error: "this stand-in runs no argument arrays" });
      return send(res, 200, { result: await host.execArgv(id!, exec.argv, exec.timeoutMs) });
    }
    return send(res, 404, { error: "not found" });
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
  server.on("upgrade", (req, socket, head) => {
    const path = new URL(req.url ?? "/", "http://node").pathname;
    const match = SESSION_PATH.exec(path);
    if (match && match[2] === "/tunnel") {
      // A preview's connection: the ticket comes with the upgrade, and the bytes go through as they are.
      const port = Number(new URL(req.url ?? "/", "http://node").searchParams.get("port"));
      if (!valid(req.headers[TICKET_HEADER] as string | undefined) || !deps.sessions) return socket.destroy();
      const host = deps.sessions;
      return wss.handleUpgrade(req, socket, head, (ws) => {
        host.tunnel(match[1]!, port).then(
          (inner) => {
            const outer = createWebSocketStream(ws);
            pipeline(outer, inner, outer, () => ws.terminate());
          },
          () => ws.close(4404, "no such session or port"),
        );
      });
    }
    if (path !== nodePaths.terminal && !(match && match[2] === "/shell")) return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => (path === nodePaths.terminal ? terminal(ws) : shell(ws, match![1]!)));
  });

  /** Bridges a terminal: typed input to it, its output back as binary frames, its exit code at the end. */
  async function bridge(socket: WebSocket, open: () => Promise<TerminalSession>) {
    const fail = (message: string) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ op: "error", message }));
      socket.close(4400, "refused");
    };
    try {
      const session = await open();
      deps.onBusy?.(1);
      session.onData((chunk) => socket.readyState === socket.OPEN && socket.send(chunk, { binary: true }));
      socket.on("message", (msg: Buffer, isBinary: boolean) => {
        const input = isBinary ? undefined : TerminalNodeFrame.safeParse(safeJson(msg.toString())).data;
        if (input?.op === "input") session.input(input.data);
        else if (input?.op === "kill") session.kill();
      });
      socket.on("close", () => session.kill());
      socket.send(JSON.stringify({ op: "ready" }));
      const code = await session.done;
      deps.onBusy?.(-1);
      if (socket.readyState === socket.OPEN) {
        socket.send(JSON.stringify({ op: "exit", code }));
        socket.close(1000, "done");
      }
    } catch (err) {
      deps.log.error({ err }, "terminal failed on the node");
      fail("the terminal could not be started");
    }
  }

  function firstFrame(socket: WebSocket, then: (data: unknown) => void) {
    const timer = setTimeout(() => socket.close(4401, "no ticket"), OPEN_TIMEOUT_MS);
    socket.once("message", (data: Buffer, binary: boolean) => {
      clearTimeout(timer);
      then(binary ? undefined : safeJson(data.toString()));
    });
  }

  function terminal(socket: WebSocket) {
    firstFrame(socket, (data) => {
      const frame = TerminalOpenFrame.safeParse(data).data;
      if (!frame || !valid(frame.ticket)) return socket.close(4401, "invalid ticket");
      const sandbox = deps.sandbox;
      if (!sandbox.terminal) {
        socket.send(JSON.stringify({ op: "error", message: "this node has no terminals" }));
        return socket.close(4400, "refused");
      }
      void bridge(socket, () =>
        sandbox.terminal!({ ...frame.request, language: frame.request.language as LabLanguage }),
      );
    });
  }

  function shell(socket: WebSocket, id: string) {
    firstFrame(socket, (data) => {
      const frame = SessionShellFrame.safeParse(data).data;
      if (!frame || !valid(frame.ticket)) return socket.close(4401, "invalid ticket");
      const host = deps.sessions;
      if (!host) return socket.close(4400, "no sessions");
      void bridge(socket, () => host.shell(id, { cols: frame.cols, rows: frame.rows, command: frame.command }));
    });
  }

  return server;
}

function send(res: ServerResponse, status: number, payload?: unknown) {
  res.writeHead(status, payload === undefined ? {} : { "content-type": "application/json" });
  res.end(payload === undefined ? undefined : JSON.stringify(payload));
}

/** A request's body as bytes, up to a limit. */
async function raw(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new Error("the request is too large");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

async function body(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > BODY_LIMIT) throw new Error("the request is too large");
    chunks.push(chunk as Buffer);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
