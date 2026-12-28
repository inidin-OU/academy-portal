// The learning app's event stream: server-sent events of what changed for the person, per allowed kind.
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { topics } from "@academy/contracts";
import { accountIdOf, companyOnly, enterable, loadAccount, mayEnter } from "../auth/accounts.js";
import { loadSettings } from "../auth/platform.js";
import { watchSession, type Claims } from "../auth/plugin.js";
import type { Sql } from "../db/client.js";
import { resolveToken } from "../modules/mcp/tokens.js";
import type { Delivery, RealtimeHub } from "../realtime/hub.js";
import { debugIgnored } from "../logging/ignored.js";

/** Kinds that carry the person's conversations: only for a connection allowed "messages". */
const MESSAGE_KINDS = /^(inbox|platform|message|mentoring\.chat|chat)/;
/** A comment line now and then, so proxies and phones keep the connection. */
export const HEARTBEAT_MS = 25_000;
/** How often a device's token is checked again, so a disconnected device's stream ends soon (tests shorten it). */
export const eventTiming = { recheckMs: 30_000 };
/** Streams one person may hold open on one node at a time. */
export const STREAMS_PER_PERSON = 4;

const open = new Map<string, number>();

/** The topics a session follows: its organisation's inbox, or every organisation the account may enter, and the account's own. */
async function topicsOf(
  sql: Sql,
  allowSignup: boolean,
  user: Claims,
): Promise<{ topic: string; organisation: string | null }[]> {
  const out: { topic: string; organisation: string | null }[] = [];
  const accountId = user.kind === "account" ? (user.acc ?? user.sub) : await accountIdOf(sql, user);
  if (user.tid && user.kind !== "account") {
    const [t] = await sql<{ slug: string }[]>`select slug from tenants where id = ${user.tid}`;
    out.push({ topic: topics.user(user.tid, user.sub), organisation: t?.slug ?? null });
  } else if (accountId) {
    const account = await loadAccount(sql, accountId);
    if (account) {
      const locked = await companyOnly(sql, account.email, (await loadSettings(sql, allowSignup)).orgSignIn);
      for (const m of await enterable(sql, account)) {
        if (mayEnter(m, locked)) out.push({ topic: topics.user(m.tenantId, m.id), organisation: m.tenantSlug });
      }
    }
  }
  if (accountId) out.push({ topic: topics.account(accountId), organisation: null });
  return out;
}

/**
 * The learning app's events (ADR 0382): one Server-Sent Events stream per device with what the web app
 * gets on its realtime socket for the person: their organisations' inboxes and their account. An event
 * names its kind, the organisation and ids; the app loads what changed through the usual routes. Nothing
 * is kept for later: on every (re)connect the stream starts with `resync`, and the app loads its lists.
 */
export async function companionEventRoutes(
  app: FastifyInstance,
  { sql, hub, allowSignup }: { sql: Sql; hub: RealtimeHub; allowSignup: boolean },
) {
  app.get("/v1/me/events", { preHandler: [app.authenticateAccount] }, async (req, reply) => {
    const user = req.user;
    const who = user.acc ?? user.sub;
    if ((open.get(who) ?? 0) >= STREAMS_PER_PERSON) {
      return reply
        .status(429)
        .header("retry-after", "60")
        .send({ error: "too_many_streams", message: "close another event stream first" });
    }
    const followed = await topicsOf(sql, allowSignup, user);
    const messages = !user.scp || user.scp.includes("mcp") || user.scp.includes("messages");

    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      ...(reply.getHeaders() as Record<string, string>),
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    });
    open.set(who, (open.get(who) ?? 0) + 1);
    let closed = false;
    let heartbeat: NodeJS.Timeout | undefined;
    let recheck: NodeJS.Timeout | undefined;
    let stopWatching = () => {};
    const write = (event: string, data: unknown) => {
      if (!closed) raw.write(`id: ${randomUUID()}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    const listeners = followed.map(({ topic, organisation }) => {
      const listener = (msg: Delivery) => {
        if (msg.op !== "message") return;
        const data = (msg.data ?? {}) as Record<string, unknown>;
        const kind = typeof data.kind === "string" ? data.kind : typeof data.type === "string" ? data.type : "changed";
        if (!messages && MESSAGE_KINDS.test(kind)) return;
        write("event", { ...data, kind, organisation });
      };
      return { topic, listener };
    });

    const close = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      clearInterval(recheck);
      stopWatching();
      for (const l of listeners)
        void hub
          .unsubscribe(l.topic, l.listener)
          .catch(
            debugIgnored(
              "companion.unsubscribe",
              "unsubscribing fails once Redis is gone; the stream is closed anyway",
            ),
          );
      const n = (open.get(who) ?? 1) - 1;
      if (n > 0) open.set(who, n);
      else open.delete(who);
      raw.end();
    };
    raw.on("close", close);

    for (const l of listeners) await hub.subscribe(l.topic, l.listener);
    // Gone while subscribing: close() ran before these listeners were in.
    if (closed) {
      for (const l of listeners)
        void hub
          .unsubscribe(l.topic, l.listener)
          .catch(
            debugIgnored(
              "companion.unsubscribe",
              "unsubscribing fails once Redis is gone; the stream is closed anyway",
            ),
          );
      return;
    }
    write("resync", { organisations: followed.map((f) => f.organisation).filter(Boolean) });
    heartbeat = setInterval(() => !closed && raw.write(": keep-alive\n\n"), HEARTBEAT_MS);
    heartbeat.unref?.();
    // A device's token: checked again in the database, so disconnecting the device or revoking the token ends it.
    const token = /^(Bearer|DPoP)\s+(acad_\S+)$/i.exec(req.headers.authorization ?? "")?.[2];
    recheck = setInterval(() => {
      if (!token) return;
      void resolveToken(sql, token, user.cid ?? "").then(
        (still) => {
          if (!still) {
            write("ended", { reason: "token" });
            close();
          }
        },
        () => {},
      );
    }, eventTiming.recheckMs);
    recheck.unref?.();
    // A session JWT: ended when the session is.
    if (!token)
      stopWatching = watchSession(app, user, () => {
        write("ended", { reason: "session" });
        close();
      });
  });
}
