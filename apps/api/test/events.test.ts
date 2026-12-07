import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Redis } from "ioredis";
import { topics, type CloudEvent } from "@academy/contracts";
import { OutboxRelay } from "../src/events/relay.js";
import { StreamConsumer, streamKey } from "../src/events/bus.js";
import { activityHandler, toActivity } from "../src/events/activity-consumer.js";
import type { Delivery } from "../src/realtime/hub.js";
import { bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const silent = { error: () => {} };

async function readStream(redis: Redis, topic: string): Promise<CloudEvent[]> {
  const entries = await redis.xrange(streamKey(topic), "-", "+");
  return entries.map(([, fields]) => JSON.parse(fields[1]!) as CloudEvent);
}

describe("stream entries", () => {
  const envelope = (id: string) =>
    JSON.stringify({
      specversion: "1.0",
      id,
      type: "test",
      source: "fixture",
      time: new Date().toISOString(),
      datacontenttype: "application/json",
      tenantid: "test",
      data: {},
    });

  it("acknowledges malformed entries and leaves handler failures pending", async () => {
    const topic = `test-${randomUUID()}`;
    const group = "events";
    const redis = ctx.services.redis;
    const conn = redis.duplicate();
    const seen: string[] = [];
    const logged: string[] = [];
    const consumer = new StreamConsumer(conn, {
      group,
      consumer: "c1",
      topics: [topic],
      blockMs: 50,
      handler: async (event) => {
        seen.push(event.id);
        if (event.id === "retry") throw new Error("temporary fixture failure");
      },
      log: { error: (_obj, message) => logged.push(message ?? "") },
    });
    await consumer.start();
    try {
      const key = streamKey(topic);
      await redis.xadd(key, "*", "note", "event", "other", envelope("never"));
      await redis.xadd(key, "*", "event", "{");
      await redis.xadd(key, "*", "event", "null");
      const failed = await redis.xadd(key, "*", "event", envelope("retry"));
      await redis.xadd(key, "*", "note", "metadata", "event", envelope("done"));
      await expect.poll(() => seen).toEqual(["retry", "done"]);
      await expect
        .poll(() => redis.xpending(key, group, "-", "+", 10))
        .toEqual([[failed, "c1", expect.anything(), expect.anything()]]);
      expect(logged.filter((m) => m === "discarding unreadable stream event")).toHaveLength(3);
    } finally {
      await consumer.stop();
      conn.disconnect();
      await redis.del(streamKey(topic));
    }
  });

  it("cleans formerly unreadable pending entries without claiming another consumer's valid delivery", async () => {
    const topic = `test-${randomUUID()}`;
    const key = streamKey(topic);
    const redis = ctx.services.redis;
    const group = "events";
    await redis.xgroup("CREATE", key, group, "0", "MKSTREAM");
    const kept = await redis.xadd(key, "*", "event", envelope("already-handled"));
    await redis.xadd(key, "*", "note", "missing-event");
    await redis.xadd(key, "*", "event", "{");
    await redis.xreadgroup("GROUP", group, "original", "STREAMS", key, ">");
    const conn = redis.duplicate();
    const seen: string[] = [];
    const discarded: string[] = [];
    const consumer = new StreamConsumer(conn, {
      group,
      consumer: "replacement",
      topics: [topic],
      blockMs: 25,
      batchSize: 1,
      handler: async (event) => {
        seen.push(event.id);
      },
      log: { error: (_obj, message) => discarded.push(message ?? "") },
    });
    try {
      await consumer.start();
      await redis.xadd(key, "*", "event", envelope("new"));
      await expect.poll(() => seen).toEqual(["new"]);
      await expect
        .poll(() => redis.xpending(key, group, "-", "+", 10))
        .toEqual([[kept, "original", expect.anything(), 1]]);
      await expect
        .poll(() => discarded)
        .toEqual(["discarding unreadable stream event", "discarding unreadable stream event"]);
    } finally {
      await consumer.stop();
      conn.disconnect();
      await redis.del(key);
    }
  });
});

describe("outbox relay", () => {
  it("publishes committed events to the bus in order and marks them published", async () => {
    const relay = new OutboxRelay(ctx.services.sql, ctx.services.publisher, silent, { batchSize: 1000 });
    // Earlier test files may leave a backlog (e.g. the lab load test); start from an empty outbox.
    while ((await relay.publishBatch()) > 0);

    const owner = await signup(ctx.app);
    const { course } = await draftCourse(ctx.app, owner.token);
    await ctx.app.inject({ method: "POST", url: `/v1/courses/${course.id}/publish`, headers: bearer(owner.token) });

    expect(await relay.publishBatch()).toBeGreaterThan(0);
    expect(await relay.publishBatch()).toBe(0);

    const content = (await readStream(ctx.services.redis, "content.v1")).filter(
      (e) => e.tenantid === owner.user.tenantId,
    );
    expect(content.map((e) => e.type)).toEqual([
      "course.created",
      "course.updated",
      "course.updated",
      "course.published",
      "lo.published",
    ]);
    const published = content.find((e) => e.type === "course.published")!;
    expect(published).toMatchObject({ specversion: "1.0", source: "academy/api", subject: `courses/${course.id}` });

    const identity = (await readStream(ctx.services.redis, "identity.v1")).filter(
      (e) => e.tenantid === owner.user.tenantId,
    );
    expect(identity.map((e) => e.type)).toEqual(["tenant.created", "user.created"]);

    const [{ pending }] = (await ctx.services.sql`
      select count(*)::int as pending from outbox where tenant_id = ${owner.user.tenantId} and published_at is null
    `) as unknown as [{ pending: number }];
    expect(pending).toBe(0);
  });

  it("leaves events unpublished when the bus is down, and retries them later", async () => {
    const owner = await signup(ctx.app);
    const failing = new OutboxRelay(
      ctx.services.sql,
      { publish: async () => Promise.reject(new Error("bus down")) },
      silent,
    );
    await expect(failing.publishBatch()).rejects.toThrow("bus down");
    const [{ pending }] = (await ctx.services.sql`
      select count(*)::int as pending from outbox where tenant_id = ${owner.user.tenantId} and published_at is null
    `) as unknown as [{ pending: number }];
    expect(pending).toBe(2);
    await new OutboxRelay(ctx.services.sql, ctx.services.publisher, silent, { batchSize: 1000 }).publishBatch();
  });
});

describe("activity feed", () => {
  it("maps events to feed items without leaking personal data", () => {
    const base = {
      specversion: "1.0",
      id: "e1",
      source: "s",
      time: "t",
      datacontenttype: "application/json",
      tenantid: "t1",
    } as const;
    expect(
      toActivity({ ...base, type: "user.created", data: { userId: "u", email: "secret@x.io", role: "learner" } }),
    ).toEqual({
      id: "e1",
      type: "user.created",
      time: "t",
      text: "A new learner joined the academy",
      params: { role: "learner" },
    });
    expect(toActivity({ ...base, type: "course.updated", data: { courseId: "c" } })).toBeNull();
    expect(toActivity({ ...base, type: "unknown.event", data: {} })).toBeNull();
  });

  it("delivers a published course to the tenant activity topic end to end", async () => {
    const owner = await signup(ctx.app);
    const topic = topics.activity(owner.user.tenantId);
    const received: Delivery[] = [];
    const listener = (m: Delivery) => received.push(m);
    await ctx.services.hub.subscribe(topic, listener);

    const conn = ctx.services.redis.duplicate();
    const consumer = new StreamConsumer(conn, {
      group: `test-${Date.now()}`,
      consumer: "c1",
      topics: ["identity.v1", "content.v1"],
      handler: activityHandler(ctx.services.hub),
      log: silent,
      blockMs: 100,
    });
    await consumer.start();
    try {
      const { course } = await draftCourse(ctx.app, owner.token, "Event Driven Design");
      await ctx.app.inject({ method: "POST", url: `/v1/courses/${course.id}/publish`, headers: bearer(owner.token) });
      await new OutboxRelay(ctx.services.sql, ctx.services.publisher, silent, { batchSize: 1000 }).publishBatch();

      await expect
        .poll(() => received.map((m) => (m.op === "message" ? (m.data as { text: string }).text : "")), {
          timeout: 5000,
        })
        .toContain("New course published: Event Driven Design");
    } finally {
      await consumer.stop();
      conn.disconnect();
      await ctx.services.hub.unsubscribe(topic, listener);
    }
  });
});
