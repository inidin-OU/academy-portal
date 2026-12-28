/** The realtime WebSocket gateway: per connection, auth, topic subscriptions, publishing, typing and WebRTC signals. */
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { WebSocket } from "ws";
import {
  ClientMessage,
  REACTIONS,
  parsePlatformTopic,
  parseTopic,
  topics,
  type PresenceMember,
  type ServerMessage,
} from "@academy/contracts";
import { withTenant, type Sql } from "../db/client.js";
import type { Claims } from "../auth/plugin.js";
import { can } from "../auth/plugin.js";
import type { Listener, RealtimeHub } from "./hub.js";
import { getSession } from "../modules/live/repo.js";
import * as catalog from "../modules/catalog/repo.js";
import { canSee } from "../modules/live/access.js";
import { hubRole } from "../modules/hubs/access.js";
import { accountIdOf } from "../auth/accounts.js";
import type { Redis } from "ioredis";
import { socketClaims, type SocketTarget } from "../auth/socket-auth.js";
import { audienceOf, tellMembers } from "../inbox/inbox.js";
import { debugIgnored, warnIgnored } from "../logging/ignored.js";

const AUTH_TIMEOUT_MS = 5_000;
const HEARTBEAT_MS = 25_000;
const MAX_SUBSCRIPTIONS = 50;
const PUBLISH_BURST = 20;
const PUBLISH_REFILL_PER_SEC = 2;
// WebRTC negotiation sends bursts of ICE candidates; signals get their own, larger budget.
const SIGNAL_BURST = 300;
const SIGNAL_REFILL_PER_SEC = 50;
// "Is typing" goes out at most this often per conversation and connection.
const TYPING_EVERY_MS = 2_000;
/** What the realtime socket's first frame opens: the DPoP proof names this path; an app token needs read access. */
const REALTIME_SOCKET: SocketTarget = { path: "/v1/realtime", scope: "learn:read" };

interface Deps {
  hub: RealtimeHub;
  sql: Sql;
  /** For the learning app's device token (ADR 0383): its proof's replay check and address. */
  redis?: Redis;
  apiUrl?: string;
  cellId?: string;
}

/** Kept for the tests of ADR 0383: the shared timing of the app's sockets (ADR 0388). */
export { appSocketTiming as socketTiming } from "../auth/socket-auth.js";

type Socket = WebSocket;
type Msg<O extends ClientMessage["op"]> = Extract<ClientMessage, { op: O }>;

/**
 * One connection's state. Every handler reads and writes this one object in place, so a value set by one frame
 * (claims, tokens, the account) is what the next frame sees.
 */
interface Conn {
  app: FastifyInstance;
  req: FastifyRequest;
  socket: Socket;
  deps: Deps;
  connId: string;
  subscriptions: Map<string, { listener: Listener; presence: boolean }>;
  claims: Claims | undefined;
  stopWatching: () => void;
  closed: boolean;
  // Frames are handled strictly in order, so awaits inside one handler
  // (authorisation queries, Redis calls) cannot interleave with the next.
  queue: Promise<void>;
  member: PresenceMember | undefined;
  tokens: number;
  lastRefill: number;
  signalTokens: number;
  lastSignalRefill: number;
  typedAt: Map<string, number>;
  account: string | null | undefined;
  authTimer: ReturnType<typeof setTimeout>;
}

/** A connection after its auth frame: claims and presence member are set for good. */
type Authed = Conn & { claims: Claims; member: PresenceMember };

/** The account behind the session (looked up once); null for access tokens and LMS people. */
async function accountOf(c: Conn): Promise<string | null> {
  if (c.account === undefined) c.account = !c.claims || c.claims.via ? null : await accountIdOf(c.deps.sql, c.claims);
  return c.account;
}

function send(c: Conn, msg: ServerMessage): void {
  if (c.socket.readyState === c.socket.OPEN) c.socket.send(JSON.stringify(msg));
}

function fail(c: Conn, code: string, message: string): void {
  return send(c, { op: "error", code, message });
}

async function authorize(c: Conn, topic: string): Promise<string | null> {
  const { sql } = c.deps;
  if (!c.claims) return "invalid topic";
  // Conversations with the platform's team: the person's own account. The team works in the
  // admin console (ADR 0264), so its topic has no subscribers here.
  const platform = parsePlatformTopic(topic);
  if (platform) {
    const acc = await accountOf(c);
    if (!acc) return "forbidden";
    return platform.kind === "account" && platform.id === acc ? null : "forbidden";
  }
  const parsed = parseTopic(topic);
  if (!parsed) return "invalid topic";
  if (c.claims.kind === "account" || parsed.tenantId !== c.claims.tid) return "forbidden";
  if (parsed.kind === "user" && parsed.id !== c.claims.sub) return "forbidden";
  if (parsed.kind === "course") {
    const user = c.claims;
    const visible = await withTenant(sql, { tenantId: c.claims.tid }, async (tx) => {
      if (can(user, "teach")) {
        const [row] = await tx`select 1 from courses where id = ${parsed.id!}`;
        return row !== undefined;
      }
      return catalog.canAccess(tx, parsed.id!, user.sub);
    });
    if (!visible) return "forbidden";
  }
  if (parsed.kind === "session") {
    const user = c.claims;
    const visible = await withTenant(sql, { tenantId: c.claims.tid, userId: c.claims.sub }, async (tx) => {
      const session = await getSession(tx, parsed.id!, user.sub);
      return session !== undefined && canSee(session, user);
    });
    if (!visible) return "forbidden";
  }
  if (parsed.kind === "hub") {
    const user = c.claims;
    const role = await withTenant(sql, { tenantId: c.claims.tid }, (tx) => hubRole(tx, user, parsed.id!));
    if (!role) return "forbidden";
  }
  return null;
}

async function handleAuth(c: Conn, msg: Msg<"auth">): Promise<void> {
  const { sql, redis, apiUrl, cellId } = c.deps;
  if (c.claims) return fail(c, "bad_request", "already authenticated");
  // The web app's session, or the learning app's device token with a proof of its key (ADR 0383, 0388).
  const auth = await socketClaims(c.app, c.req, msg, { sql, redis, apiUrl, cellId }, REALTIME_SOCKET);
  if (!auth.ok) {
    c.socket.close(4401, auth.reason);
    return;
  }
  const verified = auth.claims;
  c.stopWatching = auth.watch(() => c.socket.close(4401, "session ended"));
  c.claims = verified;
  // A session without an organisation follows only the topics outside organisations (see authorize).
  clearTimeout(c.authTimer);
  c.member = { userId: c.claims.sub, name: c.claims.name };
  return send(c, { op: "ready", userId: c.claims.sub });
}

async function handleSubscribe(c: Authed, msg: Msg<"subscribe">): Promise<void> {
  const { hub } = c.deps;
  if (c.subscriptions.has(msg.topic)) return send(c, { op: "subscribed", topic: msg.topic });
  if (c.subscriptions.size >= MAX_SUBSCRIPTIONS) return fail(c, "limit", "too many subscriptions");
  const denied = await authorize(c, msg.topic);
  if (c.closed) return;
  if (denied) return fail(c, denied === "forbidden" ? "forbidden" : "bad_request", `${denied}: ${msg.topic}`);
  const listener: Listener = (m) => send(c, m);
  const presence = msg.presence === true;
  c.subscriptions.set(msg.topic, { listener, presence });
  await hub.subscribe(msg.topic, listener);
  if (presence) await hub.join(msg.topic, c.connId, c.member);
  return send(c, {
    op: "subscribed",
    topic: msg.topic,
    ...(presence ? { presence: await hub.members(msg.topic) } : {}),
  });
}

async function handlePublish(c: Authed, msg: Msg<"publish">): Promise<void> {
  const { hub } = c.deps;
  // Clients may only broadcast on course and session channels they are subscribed to;
  // activity and inbox topics are written by the server alone.
  const kind = parseTopic(msg.topic)?.kind;
  if (!c.subscriptions.has(msg.topic) || (kind !== "course" && kind !== "session")) {
    return fail(c, "forbidden", "publishing is only allowed on subscribed course and session topics");
  }
  // Session channels carry server-authored state; clients may only add reactions.
  const reaction = kind === "session" ? (msg.data as { kind?: unknown; emoji?: unknown } | null) : null;
  if (
    kind === "session" &&
    (reaction?.kind !== "reaction" || !REACTIONS.includes(reaction.emoji as (typeof REACTIONS)[number]))
  ) {
    return fail(c, "bad_request", "only reactions may be published on session topics");
  }
  const now = Date.now();
  c.tokens = Math.min(PUBLISH_BURST, c.tokens + ((now - c.lastRefill) / 1000) * PUBLISH_REFILL_PER_SEC);
  c.lastRefill = now;
  if (c.tokens < 1) return fail(c, "rate_limited", "slow down");
  c.tokens -= 1;
  if (kind === "session") {
    await hub.publish(msg.topic, { kind: "reaction", emoji: reaction!.emoji, from: c.member });
  } else {
    await hub.publish(msg.topic, { from: c.member, data: msg.data, at: new Date(now).toISOString() });
  }
}

async function handleTyping(c: Authed, msg: Msg<"typing">): Promise<void> {
  const now = Date.now();
  const key = `${msg.scope ?? "platform"}:${msg.conversationId}`;
  if (now - (c.typedAt.get(key) ?? 0) < TYPING_EVERY_MS) return;
  c.typedAt.set(key, now);
  if (msg.scope === "inbox") return typingInInbox(c, msg);
  const acc = await accountOf(c);
  if (!acc) return fail(c, "forbidden", "sign in with your account");
  const [row] = await c.deps.sql<
    { accountId: string }[]
  >`select account_id from platform_conversations where id = ${msg.conversationId}`;
  if (!row) return fail(c, "not_found", "no such conversation");
  // Only the person types here; the team answers in the admin console, which hears nothing from here.
  if (row.accountId !== acc) return fail(c, "forbidden", "not your conversation");
  return;
}

async function typingInInbox(c: Authed, msg: Msg<"typing">): Promise<void> {
  // In the organisation's inbox (ADR 0424): to the conversation's other members, on their own
  // user topics, so nobody outside it hears of it.
  if (c.claims.kind === "account" || !c.claims.tid) return fail(c, "forbidden", "sign in to your organisation");
  const typer = c.claims;
  const to = await withTenant(c.deps.sql, { tenantId: typer.tid }, async (tx) => {
    const [m] =
      await tx`select 1 from conversation_members where conversation_id = ${msg.conversationId} and user_id = ${typer.sub}`;
    if (!m) return null;
    // Someone who may not write now (restricted communications, ADR 0297) isn't typing either.
    const [r] = await tx<
      { restricted: boolean }[]
    >`select person_restricts(${typer.sub}::uuid, 'communications') as restricted`;
    return r?.restricted ? [] : audienceOf(tx, msg.conversationId, { id: typer.sub, roles: typer.roles }, "typing");
  });
  if (!to) return fail(c, "forbidden", "not your conversation");
  await tellMembers(c.deps.hub, typer.tid, to, {
    kind: "inbox_typing",
    conversationId: msg.conversationId,
    userId: typer.sub,
    name: typer.name,
  });
  return;
}

async function handleSignal(c: Authed, msg: Msg<"signal">): Promise<void> {
  const { hub } = c.deps;
  if (!c.claims.tid) return fail(c, "forbidden", "join the session channel first");
  // Point-to-point relay for WebRTC negotiation. The sender must be in the
  // session room and the recipient present in it, so signals cannot be
  // used to message arbitrary users.
  const sessionTopic = topics.session(c.claims.tid, msg.sessionId);
  if (!c.subscriptions.has(sessionTopic)) return fail(c, "forbidden", "join the session channel first");
  const now = Date.now();
  c.signalTokens = Math.min(SIGNAL_BURST, c.signalTokens + ((now - c.lastSignalRefill) / 1000) * SIGNAL_REFILL_PER_SEC);
  c.lastSignalRefill = now;
  if (c.signalTokens < 1) return fail(c, "rate_limited", "too many signals");
  c.signalTokens -= 1;
  if (!(await hub.members(sessionTopic)).some((m) => m.userId === msg.to)) {
    return fail(c, "not_found", "recipient is not in the session");
  }
  await hub.publish(topics.user(c.claims.tid, msg.to), {
    kind: "signal",
    sessionId: msg.sessionId,
    from: c.claims.sub,
    data: msg.data,
  });
}

async function handle(c: Conn, msg: ClientMessage): Promise<void> {
  if (msg.op === "ping") return send(c, { op: "pong" });
  if (msg.op === "auth") return handleAuth(c, msg);
  if (!c.claims || !c.member) return fail(c, "unauthenticated", "send an auth frame first");
  const a = c as Authed;
  if (msg.op === "subscribe") return handleSubscribe(a, msg);
  if (msg.op === "unsubscribe") {
    await drop(c, msg.topic);
    return send(c, { op: "unsubscribed", topic: msg.topic });
  }
  if (msg.op === "publish") return handlePublish(a, msg);
  if (msg.op === "typing") return handleTyping(a, msg);
  if (msg.op === "signal") return handleSignal(a, msg);
}

async function drop(c: Conn, topic: string): Promise<void> {
  const s = c.subscriptions.get(topic);
  if (!s) return;
  c.subscriptions.delete(topic);
  await c.deps.hub.unsubscribe(topic, s.listener);
  if (s.presence && c.member) await c.deps.hub.leave(topic, c.connId, c.member);
}

/** A fresh connection's state; starts the auth timeout. */
function openConn(app: FastifyInstance, socket: Socket, req: FastifyRequest, deps: Deps): Conn {
  return {
    app,
    req,
    socket,
    deps,
    connId: randomUUID(),
    subscriptions: new Map(),
    claims: undefined,
    stopWatching: () => {},
    closed: false,
    queue: Promise.resolve(),
    member: undefined,
    tokens: PUBLISH_BURST,
    lastRefill: Date.now(),
    signalTokens: SIGNAL_BURST,
    lastSignalRefill: Date.now(),
    typedAt: new Map(),
    account: undefined,
    authTimer: setTimeout(() => socket.close(4401, "authentication timeout"), AUTH_TIMEOUT_MS),
  };
}

/**
 * WebSocket endpoint at /v1/realtime. Protocol (see @academy/contracts):
 * the first frame must be `auth`; afterwards clients subscribe to
 * tenant-scoped topics, each authorised against the token's claims. Sessions
 * without an organisation (free learners) follow only the topics outside
 * organisations: their account's.
 */
export async function realtimeRoutes(app: FastifyInstance, { hub, sql, redis, apiUrl, cellId }: Deps): Promise<void> {
  const deps: Deps = { hub, sql, redis, apiUrl, cellId };
  app.get("/v1/realtime", { websocket: true }, (socket: WebSocket, req) => {
    const c = openConn(app, socket, req, deps);
    const heartbeat = setInterval(() => {
      if (!c.member) return;
      for (const [topic, s] of c.subscriptions) {
        if (s.presence)
          hub
            .join(topic, c.connId, c.member, false)
            .catch(
              warnIgnored(
                "realtime.presence",
                "a presence couldn't be renewed: the member may show as away for a moment",
              ),
            );
      }
    }, HEARTBEAT_MS);

    socket.on("message", (raw) => {
      let msg: ClientMessage;
      try {
        msg = ClientMessage.parse(JSON.parse(raw.toString()));
      } catch {
        return fail(c, "bad_request", "malformed message");
      }
      c.queue = c.queue.then(() =>
        handle(c, msg).catch((err) => {
          app.log.error({ err }, "realtime handler failed");
          fail(c, "internal", "internal error");
        }),
      );
    });

    socket.on("close", () => {
      c.stopWatching();
      c.closed = true;
      clearTimeout(c.authTimer);
      clearInterval(heartbeat);
      // Runs after any in-flight frame, so a subscribe that was mid-way is cleaned up too.
      c.queue = c.queue.then(async () => {
        // A copy: dropping a topic deletes it from the map.
        for (const topic of Array.from(c.subscriptions.keys()))
          await drop(c, topic).catch(
            debugIgnored("realtime.drop", "a topic that can't be dropped ends with the connection"),
          );
      });
    });
  });
}
