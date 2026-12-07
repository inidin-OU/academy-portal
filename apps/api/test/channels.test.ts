import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { WebhookCreated } from "@academy/contracts";
import { channelMessage, slackBody, teamsBody } from "../src/webhooks/channels.js";
import { emitTimedWebhookEvents } from "../src/webhooks/timed.js";
import { bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
let server: Server;
let base: string;
const received: { path: string; body: string }[] = [];

beforeAll(async () => {
  ctx = await createTestApp();
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c: Buffer) => (body += c.toString()));
    req.on("end", () => {
      received.push({ path: req.url ?? "", body });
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

const call = (method: "GET" | "POST" | "PATCH", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
const sentTo = (path: string) => received.filter((r) => r.path === path).map((r) => JSON.parse(r.body));
const drain = async () => {
  while ((await ctx.services.webhooks.runOnce()) > 0);
};

/** An organisation with a published course and two teams; the owner is in the first. */
async function organisation() {
  const org = await signup(ctx.app);
  const { course } = await draftCourse(ctx.app, org.token, "Fire safety");
  await call("POST", `/v1/courses/${course.id}/publish`, org.token);
  const ops = (await call("POST", "/v1/teams", org.token, { name: "Operations" })).json().team;
  const sales = (await call("POST", "/v1/teams", org.token, { name: "Sales" })).json().team;
  const [owner] = await ctx.services.sql<
    { id: string }[]
  >`select id from users where email = ${`owner@${org.slug}.test`}`;
  await call("POST", `/v1/teams/${ops.id}/members`, org.token, { userIds: [owner!.id] });
  return { org, course, ops, sales };
}

describe("Teams and Slack channels", () => {
  it("only takes news about teams, courses and sessions", async () => {
    const { org, ops } = await organisation();
    const res = await call("POST", "/v1/admin/webhooks", org.token, {
      url: `${base}/x`,
      format: "teams",
      events: ["requirement.created", "person.created"],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("webhook_channel_events");
    const json = await call("POST", "/v1/admin/webhooks", org.token, {
      url: `${base}/x`,
      events: ["person.created"],
      teamId: ops.id,
    });
    expect(json.statusCode).toBe(400);
  });

  it("posts an Adaptive Card to a team's Teams channel, without names of people", async () => {
    const { org, course, ops, sales } = await organisation();
    const created: WebhookCreated = (
      await call("POST", "/v1/admin/webhooks", org.token, {
        url: `${base}/teams`,
        format: "teams",
        locale: "de",
        teamId: ops.id,
        events: ["requirement.created", "team.training_overview"],
      })
    ).json();
    expect(created.webhook).toMatchObject({ format: "teams", locale: "de", team: { id: ops.id, name: "Operations" } });
    await call("POST", `/v1/teams/${ops.id}/requirements`, org.token, {
      courseId: course.id,
      kind: "mandatory",
      dueDays: 10,
    });
    // Another team's training does not reach this channel.
    await call("POST", `/v1/teams/${sales.id}/requirements`, org.token, {
      courseId: course.id,
      kind: "mandatory",
      dueDays: 10,
    });
    await drain();
    const cards = sentTo("/teams");
    expect(cards).toHaveLength(1);
    const card = cards[0];
    expect(card).toMatchObject({
      type: "message",
      attachments: [{ contentType: "application/vnd.microsoft.card.adaptive" }],
    });
    const content = card.attachments[0].content;
    expect(content.body[0].text).toBe("Operations: neue Pflichtschulung");
    expect(content.body[1].text).toContain("„Fire safety“");
    expect(content.body[1].text).toContain("1 Person im Team");
    expect(content.actions[0].url).toContain(`/courses/${course.id}`);
    expect(JSON.stringify(card)).not.toContain(`owner@${org.slug}.test`);

    // The weekly overview: once per week, counts only.
    await emitTimedWebhookEvents(ctx.services.sql);
    await emitTimedWebhookEvents(ctx.services.sql);
    await drain();
    const overview = sentTo("/teams").filter((c) => c.attachments[0].content.body[0].text.includes("diese Woche"));
    expect(overview).toHaveLength(1);
    expect(overview[0].attachments[0].content.body[1].text).toMatch(/^0 überfällig · 1 fällig in 14 Tagen/);
  });

  it("posts Block Kit to Slack and a test message", async () => {
    const { org, course } = await organisation();
    const created: WebhookCreated = (
      await call("POST", "/v1/admin/webhooks", org.token, {
        url: `${base}/slack`,
        format: "slack",
        events: ["course.published"],
      })
    ).json();
    const test = await call("POST", `/v1/admin/webhooks/${created.webhook.id}/test`, org.token);
    expect(test.json().delivery.status).toBe("delivered");
    // Back to draft (without an event), then published again.
    await ctx.services.sql`update courses set status = 'draft' where id = ${course.id}`;
    await call("POST", `/v1/courses/${course.id}/publish`, org.token);
    await drain();
    const [first, second] = sentTo("/slack");
    expect(first.blocks[0].text.text).toContain("Test message");
    expect(second).toMatchObject({ text: "New course: Fire safety: Now available at " + `Org ${org.slug}.` });
    expect(second.blocks[1].elements[0].url).toContain(`/courses/${course.id}`);
  });

  it("formats sessions in the channel's language and escapes Slack markup", () => {
    const names = { organisation: "ACME", team: null, course: null };
    const event = {
      type: "live_session.cancelled",
      data: { sessionId: "s1", title: "Q&A <live>", scheduledStart: "2026-11-02T09:00:00.000Z", durationMinutes: 45 },
    };
    const m = channelMessage(event, names, "de", "https://academy.example", "Europe/Berlin")!;
    expect(m.title).toBe("Termin abgesagt: Q&A <live>");
    expect(m.text).toContain("45 Minuten");
    expect(m.link).toBe("https://academy.example/live/s1");
    expect((slackBody(m) as { blocks: { text: { text: string } }[] }).blocks[0]!.text.text).toContain(
      "Q&amp;A &lt;live&gt;",
    );
    expect((teamsBody(m) as { attachments: { content: { version: string } }[] }).attachments[0]!.content.version).toBe(
      "1.4",
    );
    expect(channelMessage({ type: "person.created", data: {} }, names, "en", "https://x", "UTC")).toBeNull();
    // The start in each reader's zone (ADR 0535 addendum Z6): Teams' DATE()/TIME(), Slack's <!date>; the fallback
    // names the organisation's zone, never UTC.
    expect(m.text).not.toContain("UTC");
    const card = JSON.stringify(teamsBody(m));
    expect(card).toContain("{{DATE(2026-11-02T09:00:00Z, LONG)}} {{TIME(2026-11-02T09:00:00Z)}}");
    const slack = slackBody(m) as { text: string; blocks: { text: { text: string } }[] };
    expect(slack.blocks[0]!.text.text).toContain(
      `<!date^${Date.parse("2026-11-02T09:00:00Z") / 1000}^{date_long} {time}|`,
    );
    expect(slack.text).toContain("(Europe/Berlin)");
  });
});
