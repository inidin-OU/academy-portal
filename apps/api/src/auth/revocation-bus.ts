// The revocation bus: ended sessions are told to every API node at once, so open sockets check them that moment.
import type { Redis } from "ioredis";
import { warnIgnored } from "../logging/ignored.js";

/**
 * Ended sessions told at once to every API node: a revocation (sign-out,
 * suspension, password reset, erasure) is published here, and the open sockets of the person on any
 * node check their session that moment instead of at their next minute. The timers stay as the fallback
 * when a message is lost.
 */
export const REVOKED_CHANNEL = "auth:revoked";

/** Whose tokens ended: a membership (`user`), every membership of an account, or one sign-in. */
export interface Revoked {
  user?: string;
  account?: string;
  sid?: string;
}

type Publisher = { publish?: (channel: string, message: string) => Promise<unknown> };

/** Tells every node; never fails the revocation itself (the key in Redis already holds). */
export async function announceRevoked(redis: Publisher, revoked: Revoked): Promise<void> {
  if (typeof redis.publish !== "function") return;
  await redis
    .publish(REVOKED_CHANNEL, JSON.stringify(revoked))
    .catch(
      warnIgnored(
        "auth.revocation-announce",
        "other nodes don't hear a revocation at once: the key in Redis already holds it",
      ),
    );
}

const watchers = new Set<(revoked: Revoked) => void>();

/** Calls `fn` for every revocation any node announces; returns the function that stops it. */
export function onRevoked(fn: (revoked: Revoked) => void): () => void {
  watchers.add(fn);
  return () => void watchers.delete(fn);
}

/** Whether a revocation concerns a session with these claims. */
export const concerns = (claims: { sub: string; acc?: string | undefined; sid?: string | undefined }, r: Revoked) =>
  (!!r.user && r.user === claims.sub) || (!!r.account && r.account === claims.acc) || (!!r.sid && r.sid === claims.sid);

/** Hands a message of the revocation channel to the watchers; other channels are left alone. */
export function deliverRevocation(channel: string, raw: string): void {
  if (channel !== REVOKED_CHANNEL) return;
  let revoked: Revoked;
  try {
    revoked = JSON.parse(raw) as Revoked;
  } catch {
    return;
  }
  for (const w of watchers) w(revoked);
}

/** Listens on a subscriber connection (one per node; it may carry other channels too). */
export async function listenForRevocations(sub: Redis): Promise<void> {
  sub.on("message", deliverRevocation);
  await sub.subscribe(REVOKED_CHANNEL);
}
