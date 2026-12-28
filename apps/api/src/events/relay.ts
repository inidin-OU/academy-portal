// The outbox relay: events written with their change are published in order, at least once.
import type { CloudEvent } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import type { EventPublisher } from "./bus.js";
import { debugIgnored } from "../logging/ignored.js";

interface Logger {
  error(obj: unknown, msg?: string): void;
}

/**
 * Polls the outbox and publishes unpublished events in insertion order. Rows are
 * claimed with SKIP LOCKED so several relay replicas can run side by side.
 * Publishing happens before the row is marked, giving at-least-once delivery.
 */
export class OutboxRelay {
  private timer: NodeJS.Timeout | undefined;
  private stopped = true;
  private inFlight: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly sql: Sql,
    private readonly publisher: EventPublisher,
    private readonly log: Logger,
    private readonly opts: { batchSize?: number; intervalMs?: number } = {},
  ) {}

  async publishBatch(): Promise<number> {
    const limit = this.opts.batchSize ?? 100;
    return (await this.sql.begin(async (tx) => {
      const rows = await tx<{ id: string; topic: string; payload: CloudEvent }[]>`
        select id, topic, payload from outbox
        where published_at is null
        order by seq
        limit ${limit}
        for update skip locked
      `;
      for (const row of rows) await this.publisher.publish(row.topic, row.payload);
      if (rows.length) {
        await tx`update outbox set published_at = now() where id in ${tx(rows.map((r) => r.id))}`;
      }
      return rows.length;
    })) as number;
  }

  start(): void {
    this.stopped = false;
    const tick = async () => {
      if (this.stopped) return;
      let delay = this.opts.intervalMs ?? 250;
      try {
        const run = this.publishBatch();
        this.inFlight = run;
        // A full batch means there is probably more waiting: drain immediately.
        if ((await run) === (this.opts.batchSize ?? 100)) delay = 0;
      } catch (err) {
        this.log.error({ err }, "outbox relay failed");
        delay = 2000;
      }
      if (!this.stopped) this.timer = setTimeout(tick, delay);
    };
    this.timer = setTimeout(tick, 0);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.inFlight.catch(
      debugIgnored("events.relay-stop", "stopping waits for the round at work; its failure was said by the round"),
    );
  }
}
