import type { Redis } from "ioredis";
import type { PresenceMember, ServerMessage } from "@academy/contracts";

export type Delivery = Extract<ServerMessage, { op: "message" } | { op: "presence" }>;
export type Listener = (msg: Delivery) => void;

const channel = (topic: string) => `rt:${topic}`;
const presenceKey = (topic: string) => `presence:${topic}`;

/** Presence entries not refreshed within this window are considered gone. */
export const PRESENCE_TTL_MS = 60_000;

/**
 * Topic fan-out across gateway nodes (HLD §12). Each node subscribes to the
 * Redis channel of a topic once, when its first local listener arrives, and
 * dispatches incoming messages to its local listeners.
 */
export class RealtimeHub {
  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(
    private readonly pub: Redis,
    private readonly sub: Redis,
  ) {
    this.sub.on("message", (ch: string, raw: string) => {
      // The connection carries other channels too (auth:revoked); only rt:* are topics.
      if (!ch.startsWith("rt:")) return;
      const topic = ch.slice("rt:".length);
      const set = this.listeners.get(topic);
      if (!set) return;
      const msg = JSON.parse(raw) as Delivery;
      for (const l of set) l(msg);
    });
  }

  async subscribe(topic: string, listener: Listener): Promise<void> {
    let set = this.listeners.get(topic);
    if (!set) {
      set = new Set();
      this.listeners.set(topic, set);
      await this.sub.subscribe(channel(topic));
    }
    set.add(listener);
  }

  async unsubscribe(topic: string, listener: Listener): Promise<void> {
    const set = this.listeners.get(topic);
    if (!set) return;
    set.delete(listener);
    if (set.size === 0) {
      this.listeners.delete(topic);
      await this.sub.unsubscribe(channel(topic));
    }
  }

  async publish(topic: string, data: unknown): Promise<void> {
    const msg: Delivery = { op: "message", topic, data };
    await this.pub.publish(channel(topic), JSON.stringify(msg));
  }

  /** Registers (or refreshes) a connection's presence on a topic. */
  async join(topic: string, connId: string, member: PresenceMember, announce = true): Promise<void> {
    await this.pub.hset(presenceKey(topic), connId, JSON.stringify({ ...member, ts: Date.now() }));
    await this.pub.pexpire(presenceKey(topic), PRESENCE_TTL_MS * 2);
    if (announce) await this.announce(topic, "join", member);
  }

  async leave(topic: string, connId: string, member: PresenceMember): Promise<void> {
    await this.pub.hdel(presenceKey(topic), connId);
    // Only announce a leave once the user has no other live connection on the topic.
    if (!(await this.members(topic)).some((m) => m.userId === member.userId)) {
      await this.announce(topic, "leave", member);
    }
  }

  /** Live members of a topic, deduplicated by user (one user may have several tabs). */
  async members(topic: string): Promise<PresenceMember[]> {
    const entries = await this.pub.hgetall(presenceKey(topic));
    const cutoff = Date.now() - PRESENCE_TTL_MS;
    const byUser = new Map<string, PresenceMember>();
    for (const raw of Object.values(entries)) {
      const { ts, ...member } = JSON.parse(raw) as PresenceMember & { ts: number };
      if (ts >= cutoff) byUser.set(member.userId, member);
    }
    return [...byUser.values()];
  }

  listenerCount(topic: string): number {
    return this.listeners.get(topic)?.size ?? 0;
  }

  private async announce(topic: string, event: "join" | "leave", member: PresenceMember): Promise<void> {
    const msg: Delivery = { op: "presence", topic, event, member };
    await this.pub.publish(channel(topic), JSON.stringify(msg));
  }
}
