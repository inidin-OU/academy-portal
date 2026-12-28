/**
 * Event bus abstraction. Development and tests use Redis Streams; production
 * swaps in a Kafka implementation behind the same interface (HLD §13.1).
 */

import type { Redis } from "ioredis";
import type { CloudEvent } from "@academy/contracts";
import { withLogContext, type LogContext } from "../logging/context.js";

/** Publishes one event to a topic. */
export interface EventPublisher {
  publish(topic: string, event: CloudEvent): Promise<void>;
}

/** The Redis stream of a topic. */
export const streamKey = (topic: string) => `stream:${topic}`;

/** Publishes to Redis Streams, each stream capped at about `maxLen` entries. */
export class RedisStreamPublisher implements EventPublisher {
  constructor(
    private readonly redis: Redis,
    private readonly maxLen = 100_000,
  ) {}

  async publish(topic: string, event: CloudEvent): Promise<void> {
    await this.redis.xadd(streamKey(topic), "MAXLEN", "~", this.maxLen, "*", "event", JSON.stringify(event));
  }
}

/** Handles one event of a topic; it may see an event more than once. */
export type EventHandler = (event: CloudEvent, topic: string) => Promise<void>;

interface Logger {
  error(obj: unknown, msg?: string): void;
}

/** Decode the field/value pairs without treating another field's value as the event key. */
function readEvent(fields: string[]): CloudEvent | null {
  const index = fields.findIndex((key, i) => i % 2 === 0 && key === "event");
  const raw = index < 0 ? undefined : fields[index + 1];
  if (!raw) return null;
  try {
    const event = JSON.parse(raw) as Partial<CloudEvent> | null;
    return event?.specversion === "1.0" &&
      typeof event.id === "string" &&
      typeof event.type === "string" &&
      typeof event.tenantid === "string" &&
      typeof event.source === "string" &&
      typeof event.time === "string" &&
      event.datacontenttype === "application/json" &&
      "data" in event
      ? (event as CloudEvent)
      : null;
  } catch {
    return null;
  }
}

/** The log context of an event's handling: `event.<topic>` and the event's id, and its organisation. */
function eventLogContext(event: CloudEvent, topic: string): LogContext {
  const kind = `event.${topic}`
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, "_")
    .slice(0, 40);
  const tenant = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(event.tenantid)
    ? event.tenantid
    : undefined;
  return { job: { kind, id: event.id.slice(0, 64) }, ...(tenant ? { tenant } : {}) };
}

/**
 * Consumer-group reader over one or more streams. Readable entries are acknowledged after the handler
 * resolves. Handlers must be idempotent (dedupe on `event.id`). Unreadable entries are logged and discarded.
 */
export class StreamConsumer {
  private running = false;
  private loop: Promise<void> | undefined;
  private readonly oldPending = new Map<string, { start: string; end: string }>();

  constructor(
    private readonly redis: Redis,
    private readonly opts: {
      group: string;
      consumer: string;
      topics: string[];
      handler: EventHandler;
      log: Logger;
      blockMs?: number;
      batchSize?: number;
    },
  ) {}

  async start(): Promise<void> {
    this.oldPending.clear();
    for (const topic of this.opts.topics) {
      const key = streamKey(topic);
      try {
        await this.redis.xgroup("CREATE", key, this.opts.group, "$", "MKSTREAM");
      } catch (err) {
        if (!String(err).includes("BUSYGROUP")) throw err;
        const [, , end] = await this.redis.xpending(key, this.opts.group);
        if (typeof end === "string") this.oldPending.set(key, { start: "-", end });
      }
    }
    this.running = true;
    this.loop = this.run();
  }

  async stop(): Promise<void> {
    this.running = false;
    await this.loop;
  }

  /** Check one page per stream from before this start, leaving readable entries with their current consumers. */
  private async discardOldUnreadable(): Promise<void> {
    const count = this.opts.batchSize ?? 50;
    for (const [key, cursor] of this.oldPending) {
      const rows = (await this.redis.xpending(key, this.opts.group, cursor.start, cursor.end, count)) as [
        string,
        string,
        number,
        number,
      ][];
      await Promise.all(
        rows.map(async ([id]) => {
          const [entry] = await this.redis.xrange(key, id, id);
          if (entry && readEvent(entry[1])) return;
          if (await this.redis.xack(key, this.opts.group, id)) {
            this.opts.log.error({ id, topic: key.slice("stream:".length) }, "discarding unreadable stream event");
          }
        }),
      );
      const last = rows.at(-1)?.[0];
      if (rows.length === count && last && last !== cursor.end) cursor.start = `(${last}`;
      else this.oldPending.delete(key);
    }
  }

  /** Hands each read entry to the handler, one after another; an entry is acknowledged once it is handled. */
  private async deliver(res: [string, [string, string[]][]][]): Promise<void> {
    for (const [key, entries] of res) {
      const topic = key.slice("stream:".length);
      for (const [id, fields] of entries) {
        const event = readEvent(fields);
        try {
          // The handler's lines name the event as their job (ADR 0667).
          if (event) await withLogContext(eventLogContext(event, topic), () => this.opts.handler(event, topic));
          else this.opts.log.error({ id, topic }, "discarding unreadable stream event");
          await this.redis.xack(key, this.opts.group, id);
        } catch (err) {
          // Left pending; a future reclaim pass (XAUTOCLAIM) will retry it.
          this.opts.log.error({ err, id, topic }, "event handler failed");
        }
      }
    }
  }

  private async run(): Promise<void> {
    const keys = this.opts.topics.map(streamKey);
    while (this.running) {
      try {
        if (this.oldPending.size) await this.discardOldUnreadable();
        const res = (await this.redis.xreadgroup(
          "GROUP",
          this.opts.group,
          this.opts.consumer,
          "COUNT",
          this.opts.batchSize ?? 50,
          "BLOCK",
          this.opts.blockMs ?? 1000,
          "STREAMS",
          ...keys,
          ...keys.map(() => ">"),
        )) as [string, [string, string[]][]][] | null;
        if (!res) continue;
        await this.deliver(res);
      } catch (err) {
        if (!this.running) break;
        this.opts.log.error({ err }, "stream read failed");
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  }
}
