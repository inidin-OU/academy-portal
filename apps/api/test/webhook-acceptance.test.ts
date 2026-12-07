import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { withTenant, type Tx } from "../src/db/client.js";
import { BadgeIssuer } from "../src/interop/badges.js";
import { badgeHandler } from "../src/modules/badges/handler.js";
import { issueRoundCertificates } from "../src/modules/teams/certificates.js";
import { emitTimedWebhookEvents } from "../src/webhooks/timed.js";
import { F_WEBHOOK_SECRET, newWebhookSecret, signWebhook } from "../src/webhooks/delivery.js";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext, server: Server, base: string, issuer: BadgeIssuer;
const received: { path: string; headers: IncomingMessage["headers"]; body: string }[] = [];
beforeAll(async () => {
  ctx = await createTestApp();
  issuer = new BadgeIssuer(ctx.services.kms, "https://api.example");
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk.toString();
    });
    req.on("end", () => {
      received.push({ path: req.url!, headers: req.headers, body });
      res.statusCode = req.url === "/gone-queue" ? 410 : 200;
      res.end("ok");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await ctx.close();
});
const call = (token: string, method: "GET" | "POST" | "PATCH" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
const sent = (path: string) => received.filter((r) => r.path === path);
async function subscribe(token: string, path: string, events: string[]) {
  const res = await call(token, "POST", "/v1/admin/webhooks", { url: base + path, events });
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as { webhook: { id: string }; secret: string };
}
async function queued(path: string) {
  const owner = await signup(ctx.app),
    subscription = await subscribe(owner.token, path, ["person.updated"]);
  await withTenant(
    ctx.services.sql,
    { tenantId: owner.user.tenantId },
    (tx) => tx`update users set department='Ops' where id=${owner.user.id}`,
  );
  const [delivery] = await ctx.services.sql<
    { id: string }[]
  >`select id from webhook_deliveries where subscription_id=${subscription.webhook.id}`;
  return { owner, ...subscription, deliveryId: delivery!.id };
}
function barrier() {
  let resolve!: () => void, reject!: (reason: unknown) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
async function locked(tenantId: string, subscriptionId: string, change: (tx: Tx) => Promise<unknown>) {
  const ready = barrier(),
    release = barrier();
  const done = withTenant(ctx.services.sql, { tenantId }, async (tx) => {
    await tx`select id from webhook_subscriptions where id=${subscriptionId} for update`;
    ready.resolve();
    await release.promise;
    await change(tx);
  });
  void done.catch(ready.reject);
  await ready.promise;
  return { done, release: release.resolve };
}
const claimed = async (id: string, attempts: number) =>
  vi.waitFor(
    async () => {
      const [row] = await ctx.services.sql`select attempts from webhook_deliveries where id=${id}`;
      expect(row?.attempts).toBe(attempts);
    },
    { timeout: 5000, interval: 20 },
  );

describe("event and delivery acceptance", () => {
  it("emits actual certificates once, follows signed expiry and does not count a round as another course completion", async () => {
    const owner = await signup(ctx.app),
      learner = await addUser(ctx.app, owner, "student");
    const { webhook } = await subscribe(owner.token, "/certificates", [
      "certificate.issued",
      "certificate.expiring",
      "certificate.revoked",
      "course.completed",
      "course.completion_revoked",
    ]);
    const { course, lo } = await draftCourse(ctx.app, owner.token);
    await call(owner.token, "POST", `/v1/courses/${course.id}/publish`);
    const team = (await call(owner.token, "POST", "/v1/teams", { name: "Certificate acceptance" })).json().team;
    await call(owner.token, "POST", `/v1/teams/${team.id}/members`, { userIds: [learner.user.id] });
    await call(owner.token, "POST", `/v1/teams/${team.id}/requirements`, {
      courseId: course.id,
      kind: "mandatory",
      recurMonths: 12,
    });
    expect(
      (await call(learner.token, "PUT", `/v1/learning-objects/${lo.id}/progress`, { completed: true })).statusCode,
    ).toBe(200);
    // Test apps do not start stream consumers; exercise the real completion
    // consumer explicitly, including redelivery of its internal event.
    const handle = badgeHandler(ctx.services.sql, issuer, ctx.services.hub);
    const completed: Parameters<typeof handle>[0] = {
      specversion: "1.0",
      id: randomUUID(),
      source: "test",
      type: "lo.completed",
      time: new Date().toISOString(),
      datacontenttype: "application/json",
      tenantid: owner.user.tenantId,
      data: { learningObjectId: lo.id, courseId: course.id, userId: learner.user.id },
    };
    await handle(completed);
    await handle(completed);
    const [record] = await ctx.services.sql<
      { id: string }[]
    >`select id from training_records where user_id=${learner.user.id} and status='completed'`;
    await ctx.services.sql`update training_records set valid_until=now()+interval '20 days' where id=${record!.id}`;
    await issueRoundCertificates(ctx.services.sql, issuer);
    await issueRoundCertificates(ctx.services.sql, issuer);
    const events = async () =>
      ctx.services.sql<
        { eventType: string; payload: { data: Record<string, unknown> } }[]
      >`select event_type,payload from webhook_deliveries where subscription_id=${webhook.id}`;
    let rows = await events();
    expect(rows.filter((r) => r.eventType === "course.completed")).toHaveLength(1);
    expect(rows.filter((r) => r.eventType === "certificate.issued")).toHaveLength(2);
    const round = rows.find((r) => r.eventType === "certificate.issued" && r.payload.data.recordId === record!.id)!
      .payload.data;
    expect(round).toMatchObject({ personId: learner.user.id, courseId: course.id, teamId: team.id });
    expect(JSON.stringify(round)).not.toContain(learner.user.email);
    // Changing the round afterwards does not change the signed credential's expiry.
    await ctx.services.sql`update training_records set valid_until=now()+interval '100 days' where id=${record!.id}`;
    await Promise.all([emitTimedWebhookEvents(ctx.services.sql), emitTimedWebhookEvents(ctx.services.sql)]);
    rows = await events();
    expect(rows.filter((r) => r.eventType === "certificate.expiring")).toHaveLength(1);
    expect(rows.find((r) => r.eventType === "certificate.expiring")!.payload.data.validUntil).toBe(round.validUntil);
    await ctx.services.sql`update badges set revoked_at=now() where id=${String(round.certificateId)}`;
    await ctx.services.sql`update badges set revoked_at=revoked_at where id=${String(round.certificateId)}`;
    rows = await events();
    expect(rows.filter((r) => r.eventType === "certificate.revoked")).toHaveLength(1);
    expect(rows.filter((r) => r.eventType === "course.completion_revoked")).toHaveLength(0);
    await ctx.services
      .sql`delete from webhook_deliveries where subscription_id=${webhook.id} and event_type='certificate.expiring'`;
    await emitTimedWebhookEvents(ctx.services.sql);
    expect((await events()).filter((r) => r.eventType === "certificate.expiring")).toHaveLength(0);
  });

  it("rolls back both person changes and certificate events with their transaction", async () => {
    const owner = await signup(ctx.app),
      { course } = await draftCourse(ctx.app, owner.token);
    const { webhook } = await subscribe(owner.token, "/rollback", [
      "person.updated",
      "certificate.issued",
      "course.completed",
    ]);
    await expect(
      withTenant(ctx.services.sql, { tenantId: owner.user.tenantId }, async (tx) => {
        await tx`update users set department='Will roll back' where id=${owner.user.id}`;
        await issuer.issueForCourse(tx, {
          tenantId: owner.user.tenantId,
          tenantName: "Rollback",
          userId: owner.user.id,
          email: owner.user.email,
          course,
        });
        throw new Error("rollback acceptance");
      }),
    ).rejects.toThrow("rollback acceptance");
    expect(await ctx.services.sql`select id from webhook_deliveries where subscription_id=${webhook.id}`).toHaveLength(
      0,
    );
    expect(await ctx.services.sql`select id from badges where user_id=${owner.user.id}`).toHaveLength(0);
  });

  it.each(["pause", "delete"] as const)("honours a %s committed after claiming and before sending", async (action) => {
    const q = await queued("/" + action + "-race");
    const lock = await locked(q.owner.user.tenantId, q.webhook.id, (tx) =>
      action === "pause"
        ? tx`update webhook_subscriptions set active=false where id=${q.webhook.id}`
        : tx`delete from webhook_subscriptions where id=${q.webhook.id}`,
    );
    const run = ctx.services.webhooks.runOnce();
    try {
      await claimed(q.deliveryId, 1);
    } finally {
      lock.release();
    }
    await lock.done;
    await run;
    expect(sent("/" + action + "-race")).toHaveLength(0);
    if (action === "pause") {
      await call(q.owner.token, "PATCH", `/v1/admin/webhooks/${q.webhook.id}`, { active: true });
      await ctx.services.webhooks.runOnce();
      expect(sent("/pause-race")).toHaveLength(1);
    }
  });

  it("uses the current destination, signing key and scrubbed payload after waiting for configuration", async () => {
    const q = await queued("/old-config"),
      secret = newWebhookSecret();
    const lock = await locked(q.owner.user.tenantId, q.webhook.id, async (tx) => {
      const sealed = await ctx.services.keyring.encrypt(tx, q.owner.user.tenantId, F_WEBHOOK_SECRET, secret);
      await tx`update webhook_subscriptions set url=${base + "/new-config"},secret=${sealed} where id=${q.webhook.id}`;
      await tx`update webhook_deliveries set payload=jsonb_set(payload,'{data,email}','"[erased]"') where id=${q.deliveryId}`;
    });
    const run = ctx.services.webhooks.runOnce();
    try {
      await claimed(q.deliveryId, 1);
    } finally {
      lock.release();
    }
    await lock.done;
    await run;
    expect(sent("/old-config")).toHaveLength(0);
    expect(sent("/new-config")).toHaveLength(1);
    const message = sent("/new-config")[0]!;
    expect(JSON.parse(message.body).data.email).toBe("[erased]");
    expect(message.headers["webhook-signature"]).toBe(
      signWebhook(
        secret,
        String(message.headers["webhook-id"]),
        Number(message.headers["webhook-timestamp"]),
        message.body,
      ),
    );
  });

  it("fences a reclaimed lease so an older waiting worker cannot send again", async () => {
    const q = await queued("/lease-race"),
      lock = await locked(q.owner.user.tenantId, q.webhook.id, async () => {});
    const first = ctx.services.webhooks.runOnce();
    let second: Promise<number> | undefined;
    try {
      await claimed(q.deliveryId, 1);
      await ctx.services
        .sql`update webhook_deliveries set leased_until=now()-interval '1 second' where id=${q.deliveryId}`;
      second = ctx.services.webhooks.runOnce();
      await claimed(q.deliveryId, 2);
    } finally {
      lock.release();
    }
    await lock.done;
    await Promise.all([first, second]);
    expect(sent("/lease-race")).toHaveLength(1);
    const [row] = await ctx.services.sql`select status,attempts from webhook_deliveries where id=${q.deliveryId}`;
    expect(row).toMatchObject({ status: "delivered", attempts: 2 });
  });

  it("stops the queued deliveries after the first 410 pauses the subscription", async () => {
    const q = await queued("/gone-queue");
    await withTenant(
      ctx.services.sql,
      { tenantId: q.owner.user.tenantId },
      (tx) => tx`update users set location='Elsewhere' where id=${q.owner.user.id}`,
    );
    await ctx.services.webhooks.runOnce();
    expect(sent("/gone-queue")).toHaveLength(1);
    const rows = await ctx.services.sql`select status from webhook_deliveries where subscription_id=${q.webhook.id}`;
    expect(rows.map((r) => r.status).sort()).toEqual(["failed", "pending"]);
  });
});
