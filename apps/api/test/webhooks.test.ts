import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { WebhookCreated, WebhookDeliveryView, WebhookView } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { withTenant } from "../src/db/client.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { checkWebhookUrl, postWebhook, retryDelaySeconds, signWebhook } from "../src/webhooks/delivery.js";
import { emitTimedWebhookEvents } from "../src/webhooks/timed.js";
import { bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
let server: Server;
let base: string;
/** What the receiver got, and what it answers next (per path). */
const received: { path: string; headers: IncomingMessage["headers"]; body: string }[] = [];
const answers = new Map<string, number>();

beforeAll(async () => {
  ctx = await createTestApp();
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c: Buffer) => (body += c.toString()));
    req.on("end", () => {
      received.push({ path: req.url ?? "", headers: req.headers, body });
      res.statusCode = answers.get(req.url ?? "") ?? 200;
      res.end("ok");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await ctx.close();
});

const call = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

async function tenantOf(slug: string): Promise<string> {
  const [t] = await ctx.services.sql<{ id: string }[]>`select id from tenants where slug = ${slug}`;
  return t!.id;
}

async function subscribe(token: string, path: string, events: string[]): Promise<WebhookCreated> {
  const res = await call("POST", "/v1/admin/webhooks", token, { url: `${base}${path}`, description: "Test", events });
  expect(res.statusCode).toBe(201);
  return res.json();
}

const deliveries = async (token: string, id: string): Promise<WebhookDeliveryView[]> =>
  (await call("GET", `/v1/admin/webhooks/${id}/deliveries`, token)).json().deliveries;
const sentTo = (path: string) => received.filter((r) => r.path === path);

describe("outgoing webhooks", () => {
  it("signs Standard Webhooks messages", () => {
    // The example of the specification (https://github.com/standard-webhooks/standard-webhooks).
    expect(
      signWebhook(
        "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw",
        "msg_p5jXN8AQM9LWM0D4loKWxJek",
        1614265330,
        '{"test": 2432232314}',
      ),
    ).toBe("v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=");
    expect(retryDelaySeconds(1)).toBe(60);
    expect(retryDelaySeconds(20)).toBe(86_400);
  });

  it("delivers events from any way of writing, signed, once per subscription", async () => {
    const org = await signup(ctx.app);
    const created = await subscribe(org.token, "/people", ["person.created", "person.updated", "course.published"]);
    expect(created.secret).toMatch(/^whsec_/);
    expect(created.webhook).toMatchObject({ active: true, secretHint: created.secret.slice(0, 10), pending: 0 });
    expect(JSON.stringify((await call("GET", "/v1/admin/webhooks", org.token)).json())).not.toContain(created.secret);

    const person = await call("POST", "/v1/users", org.token, {
      email: `hook-${org.slug}@${org.slug}.test`,
      name: "Hook Person",
      roles: ["student"],
    });
    expect(person.statusCode).toBe(201);
    const tenantId = await tenantOf(org.slug);
    // A change made without the web app (as a directory sync would) makes its event too.
    await withTenant(
      ctx.services.sql,
      { tenantId },
      (tx) =>
        tx`update users set department = 'Research', job_title = 'Engineer' where email = ${`hook-${org.slug}@${org.slug}.test`}`,
    );
    // Nobody subscribed to training events: nothing is queued for them.
    const { course } = await draftCourse(ctx.app, org.token);
    expect((await call("POST", `/v1/courses/${course.id}/publish`, org.token)).statusCode).toBe(200);

    expect((await call("GET", "/v1/admin/webhooks", org.token)).json().webhooks[0].pending).toBeGreaterThanOrEqual(3);
    while ((await ctx.services.webhooks.runOnce()) > 0);
    const got = sentTo("/people");
    expect(got.map((r) => JSON.parse(r.body).type)).toEqual(
      expect.arrayContaining(["person.created", "person.updated", "course.published"]),
    );
    const updated = got.map((r) => JSON.parse(r.body)).find((e) => e.type === "person.updated");
    expect(updated).toMatchObject({
      specversion: "1.0",
      source: "academy",
      organisationid: tenantId,
      data: { changed: ["jobTitle", "department"] },
    });
    expect(JSON.stringify(updated)).not.toContain("Research");
    for (const r of got) {
      const id = r.headers["webhook-id"] as string;
      const ts = Number(r.headers["webhook-timestamp"]);
      expect(r.headers["webhook-signature"]).toBe(signWebhook(created.secret, id, ts, r.body));
      expect(JSON.parse(r.body).id).toBe(id);
    }
    const list = await deliveries(org.token, created.webhook.id);
    expect(list.every((d) => d.status === "delivered" && d.attempts === 1)).toBe(true);
    // Already delivered: a second run sends nothing again.
    const before = sentTo("/people").length;
    await ctx.services.webhooks.runOnce();
    expect(sentTo("/people").length).toBe(before);
  });

  it("retries failures, gives up after three days and pauses a failing webhook", async () => {
    const org = await signup(ctx.app);
    const { webhook } = await subscribe(org.token, "/failing", ["person.created"]);
    answers.set("/failing", 500);
    await call("POST", "/v1/users", org.token, {
      email: `fail-${org.slug}@${org.slug}.test`,
      name: "Fail",
      roles: ["student"],
    });
    await ctx.services.webhooks.runOnce();
    let [d] = await deliveries(org.token, webhook.id);
    expect(d).toMatchObject({ status: "pending", attempts: 1, lastStatus: 500 });
    expect(new Date(d!.nextAttemptAt!).getTime()).toBeGreaterThan(Date.now() + 50_000);

    // Three days later, still failing: the delivery is given up and the webhook paused.
    await ctx.services
      .sql`update webhook_deliveries set created_at = now() - interval '4 days', next_attempt_at = now() where id = ${d!.id}`;
    await ctx.services.webhooks.runOnce();
    [d] = await deliveries(org.token, webhook.id);
    expect(d).toMatchObject({ status: "failed", attempts: 2 });
    const view: WebhookView = (await call("GET", "/v1/admin/webhooks", org.token)).json().webhooks[0];
    expect(view).toMatchObject({ active: false, pausedReason: "failing" });
    expect((ctx.services.mailer as MemoryMailer).last(`owner@${org.slug}.test`)?.subject).toContain("webhook");

    // Paused: nothing new is queued. Fixed and switched on: a failed delivery can be sent again.
    await call("POST", "/v1/users", org.token, {
      email: `fail2-${org.slug}@${org.slug}.test`,
      name: "Fail 2",
      roles: ["student"],
    });
    expect(await deliveries(org.token, webhook.id)).toHaveLength(1);
    answers.set("/failing", 204);
    expect(
      (await call("PATCH", `/v1/admin/webhooks/${webhook.id}`, org.token, { active: true })).json().webhook,
    ).toMatchObject({ active: true, pausedReason: null });
    const retried = await call("POST", `/v1/admin/webhooks/${webhook.id}/deliveries/${d!.id}/retry`, org.token);
    expect(retried.json().delivery).toMatchObject({ status: "delivered", lastStatus: 204 });
  });

  it("pauses at once when the receiver says 410 Gone, and tests on demand", async () => {
    const org = await signup(ctx.app);
    const { webhook } = await subscribe(org.token, "/gone", ["person.created"]);
    const test = await call("POST", `/v1/admin/webhooks/${webhook.id}/test`, org.token);
    expect(test.json().delivery).toMatchObject({ eventType: "webhook.test", status: "delivered", lastStatus: 200 });
    expect(JSON.parse(sentTo("/gone").at(-1)!.body)).toMatchObject({
      type: "webhook.test",
      data: { webhookId: webhook.id },
    });
    answers.set("/gone", 410);
    await call("POST", "/v1/users", org.token, {
      email: `gone-${org.slug}@${org.slug}.test`,
      name: "Gone",
      roles: ["student"],
    });
    await ctx.services.webhooks.runOnce();
    expect((await call("GET", "/v1/admin/webhooks", org.token)).json().webhooks[0]).toMatchObject({
      active: false,
      pausedReason: "failing",
    });
  });

  it("queues time-based training events once", async () => {
    const org = await signup(ctx.app);
    const tenantId = await tenantOf(org.slug);
    const { webhook } = await subscribe(org.token, "/trainings", [
      "training.due_soon",
      "training.overdue",
      "training.assigned",
    ]);
    const { course } = await draftCourse(ctx.app, org.token);
    await call("POST", `/v1/courses/${course.id}/publish`, org.token);
    const team = (await call("POST", "/v1/teams", org.token, { name: "Ops" })).json().team;
    const [owner] = await ctx.services.sql<
      { id: string }[]
    >`select id from users where email = ${`owner@${org.slug}.test`}`;
    await call("POST", `/v1/teams/${team.id}/members`, org.token, { userIds: [owner!.id] });
    const req = await call("POST", `/v1/teams/${team.id}/requirements`, org.token, {
      courseId: course.id,
      kind: "mandatory",
      dueDays: 5,
    });
    expect(req.statusCode).toBeLessThan(300);
    const types = async () => (await deliveries(org.token, webhook.id)).map((d) => d.eventType).sort();
    expect(await types()).toEqual(["training.assigned"]);
    await emitTimedWebhookEvents(ctx.services.sql);
    await emitTimedWebhookEvents(ctx.services.sql);
    expect(await types()).toEqual(["training.assigned", "training.due_soon"]);
    await withTenant(
      ctx.services.sql,
      { tenantId },
      (tx) => tx`update training_records set due_at = now() - interval '1 day' where user_id = ${owner!.id}`,
    );
    await emitTimedWebhookEvents(ctx.services.sql);
    await emitTimedWebhookEvents(ctx.services.sql);
    expect(await types()).toEqual(["training.assigned", "training.due_soon", "training.overdue"]);
  });

  it("keeps organisations apart and limits who manages webhooks", async () => {
    const a = await signup(ctx.app);
    const b = await signup(ctx.app);
    const { webhook } = await subscribe(a.token, "/a", ["person.created"]);
    expect((await call("PATCH", `/v1/admin/webhooks/${webhook.id}`, b.token, { active: false })).statusCode).toBe(404);
    expect((await call("GET", `/v1/admin/webhooks/${webhook.id}/deliveries`, b.token)).statusCode).toBe(404);
    expect((await call("DELETE", `/v1/admin/webhooks/${webhook.id}`, b.token)).statusCode).toBe(404);
    expect((await call("GET", "/v1/admin/webhooks", b.token)).json().webhooks).toHaveLength(0);
    // A person created in organisation b makes no delivery for a.
    await call("POST", "/v1/users", b.token, { email: `b-${b.slug}@${b.slug}.test`, name: "B", roles: ["student"] });
    expect(await deliveries(a.token, webhook.id)).toHaveLength(0);
    const rotated = (await call("POST", `/v1/admin/webhooks/${webhook.id}/secret`, a.token)).json();
    expect(rotated.secret).not.toBe(webhook.secretHint);
    expect((await call("DELETE", `/v1/admin/webhooks/${webhook.id}`, a.token)).statusCode).toBe(200);
  });

  it("refuses insecure and internal addresses in production", async () => {
    const production = { ...loadConfig(), env: "production" } as ReturnType<typeof loadConfig>;
    await expect(checkWebhookUrl("http://example.com/hook", production)).rejects.toMatchObject({
      code: "webhook_url_insecure",
    });
    await expect(checkWebhookUrl("https://127.0.0.1/hook", production)).rejects.toMatchObject({
      code: "webhook_url_private",
    });
    await expect(checkWebhookUrl("https://[::1]/hook", production)).rejects.toMatchObject({
      code: "webhook_url_private",
    });
    await expect(checkWebhookUrl("https://user:pw@example.com/hook", production)).rejects.toMatchObject({
      code: "webhook_url_invalid",
    });
    // Checked again when connecting: a name or address that points inward is never called.
    expect(await postWebhook(`${base}/inward`, "{}", {}, { allowPrivate: false })).toMatchObject({
      status: 0,
      error: "private address refused",
    });
    expect(
      await postWebhook(`http://localhost:${new URL(base).port}/inward`, "{}", {}, { allowPrivate: false }),
    ).toMatchObject({ status: 0, error: "private address refused" });
    expect(sentTo("/inward")).toHaveLength(0);
  });
});
