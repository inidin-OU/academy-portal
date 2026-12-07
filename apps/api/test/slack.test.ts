import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { MyDeliveryView, SlackInstallView } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, waitMs, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";
import { deliverToPerson } from "../src/notify/deliver.js";

let ctx: TestContext;
let slack: Server;
let base = "";
const calls: { method: string; auth: string | undefined; body: Record<string, unknown> }[] = [];
const members = new Map<string, string>();

/** A small Slack Web API: OAuth, people by email, direct messages, the Home tab, revoking. */
function fakeSlack(): Promise<string> {
  slack = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
    });
    req.on("end", () => {
      const method = req.url!.replace(/^\/api\//, "").split("?")[0]!;
      const body = (req.headers["content-type"] ?? "").includes("json")
        ? JSON.parse(raw || "{}")
        : Object.fromEntries(new URLSearchParams(raw));
      calls.push({ method, auth: req.headers.authorization, body });
      const json = (b: unknown) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(b));
      if (method === "oauth.v2.access") {
        if (body.client_secret !== "slack-client-secret-1" || body.code !== "good-code")
          return json({ ok: false, error: "invalid_code" });
        return json({
          ok: true,
          access_token: "xoxb-test-1",
          token_type: "bot",
          bot_user_id: "B1",
          scope: "chat:write,im:write,users:read,users:read.email",
          team: { id: "T1", name: "Acme" },
        });
      }
      if (req.headers.authorization !== "Bearer xoxb-test-1") return json({ ok: false, error: "invalid_auth" });
      if (method === "users.lookupByEmail")
        return members.has(String(body.email))
          ? json({ ok: true, user: { id: members.get(String(body.email)) } })
          : json({ ok: false, error: "users_not_found" });
      if (method === "users.info")
        return json({
          ok: true,
          user: { id: body.user, profile: { email: [...members].find(([, id]) => id === body.user)?.[0] } },
        });
      return json({ ok: true });
    });
  });
  return new Promise((resolve) =>
    slack.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(slack.address() as AddressInfo).port}`)),
  );
}

beforeAll(async () => {
  base = await fakeSlack();
  ctx = await createTestApp({ slack: { apiUrl: `${base}/api`, authorizeUrl: `${base}/oauth/v2/authorize` } });
  // One platform app, one workspace: nothing left over from an earlier run.
  await ctx.services.sql`delete from platform_slack`;
  await ctx.services.sql`delete from slack_installations where team_id = 'T1'`;
});
afterAll(async () => {
  await ctx.close();
  slack.close();
});
const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
const SIGNING = "slack-signing-secret-1";
const event = (payload: object, secret = SIGNING) => {
  const raw = JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  return ctx.app.inject({
    method: "POST",
    url: "/v1/slack/events",
    payload: raw,
    headers: {
      "content-type": "application/json",
      "x-slack-request-timestamp": ts,
      "x-slack-signature": `v0=${createHmac("sha256", secret).update(`v0:${ts}:${raw}`).digest("hex")}`,
    },
  });
};
const until = async (pred: () => boolean) => {
  for (let i = 0; i < waitMs(2000) / 20 && !pred(); i++) await new Promise((r) => setTimeout(r, 20));
  return pred();
};

describe("the Slack app (ADR 0065)", () => {
  it("is installed per organisation once the platform has its app, delivers direct messages and serves the Home tab", async () => {
    const owner = await signup(ctx.app);
    const learner = await addUser(ctx.app, owner, "student");
    members.set(owner.user.email, "U1");
    members.set(learner.user.email, "U2");
    const deps = {
      sql: ctx.services.sql,
      keyring: ctx.services.keyring,
      kms: ctx.services.kms,
      config: { ...loadConfig(), slack: { apiUrl: `${base}/api`, authorizeUrl: `${base}/oauth/v2/authorize` } },
    };

    // No platform app yet: nothing to install. The admin console sets it up, its secrets sealed with the platform key.
    expect(((await call("GET", "/v1/admin/slack", owner.token)).json().slack as SlackInstallView).available).toBe(
      false,
    );
    expect((await call("POST", "/v1/admin/slack/install", owner.token)).json().error).toBe("slack_unavailable");
    const { kms } = ctx.services;
    await ctx.services.sql`insert into platform_slack (id, client_id, client_secret, signing_secret, updated_by)
      values (true, '123.456', ${kms.sealSecret("slack-client-secret-1")}, ${kms.sealSecret(SIGNING)}, null)`;
    expect(((await call("GET", "/v1/admin/slack", owner.token)).json().slack as SlackInstallView).available).toBe(true);

    // Installing: Slack's page with the bot scopes, then back with a code; the state is used once.
    const start = new URL((await call("POST", "/v1/admin/slack/install", owner.token)).json().url);
    expect(start.searchParams.get("scope")).toBe("chat:write,im:write,im:history,users:read,users:read.email");
    const state = start.searchParams.get("state")!;
    const back = await ctx.app.inject({
      method: "GET",
      url: `/v1/slack/oauth/callback?code=good-code&state=${encodeURIComponent(state)}`,
    });
    expect(back.headers.location).toContain("slack=installed");
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: `/v1/slack/oauth/callback?code=good-code&state=${encodeURIComponent(state)}`,
        })
      ).headers.location,
    ).toContain("slack=failed");
    expect(
      ((await call("GET", "/v1/admin/slack", owner.token)).json().slack as SlackInstallView).installed,
    ).toMatchObject({ teamName: "Acme" });
    const [stored] = await ctx.services.sql<
      { botToken: unknown }[]
    >`select bot_token from slack_installations where team_id = 'T1'`;
    expect(JSON.stringify(stored!.botToken)).not.toContain("xoxb-test-1");

    // A test message to the administrator, found by email.
    expect((await call("POST", "/v1/admin/slack/test", owner.token)).statusCode).toBe(200);
    expect(calls.filter((c) => c.method === "chat.postMessage").at(-1)!.body).toMatchObject({ channel: "U1" });

    // Delivery: email by default; Slack when the person (or the organisation) chooses it; email again for strangers.
    expect(
      await deliverToPerson(deps, owner.user.tenantId, learner.user.id, {
        title: "Due soon",
        text: "Fire safety is due on 31 Oct.",
      }),
    ).toBeNull();
    const mine = (await call("PUT", "/v1/me/delivery", learner.token, { channel: "slack" })).json()
      .delivery as MyDeliveryView;
    expect(mine).toEqual({ own: "slack", effective: "slack", available: ["email", "slack"] });
    expect(
      await deliverToPerson(deps, owner.user.tenantId, learner.user.id, {
        title: "Due soon",
        text: "Fire safety is due.",
        link: { url: "https://academy.test/courses/1", label: "Open course" },
      }),
    ).toBe("slack");
    const dm = calls.filter((c) => c.method === "chat.postMessage").at(-1)!.body as {
      channel: string;
      blocks: { elements?: { url: string }[] }[];
    };
    expect(dm.channel).toBe("U2");
    expect(dm.blocks[1]!.elements![0]!.url).toBe("https://academy.test/courses/1");
    const stranger = await addUser(ctx.app, owner, "student");
    await call("PUT", "/v1/admin/slack/delivery", owner.token, { defaultChannel: "slack" });
    expect(await deliverToPerson(deps, owner.user.tenantId, stranger.user.id, { title: "x", text: "y" })).toBeNull();

    // Events: signed only; the Home tab for a member; uninstalling forgets the token.
    expect((await event({ type: "url_verification", challenge: "abc" })).json()).toEqual({ challenge: "abc" });
    expect((await event({ type: "url_verification", challenge: "abc" }, "wrong")).statusCode).toBe(401);
    expect(
      (
        await event({
          type: "event_callback",
          team_id: "T1",
          event: { type: "app_home_opened", tab: "home", user: "U2" },
        })
      ).statusCode,
    ).toBe(200);
    expect(await until(() => calls.some((c) => c.method === "views.publish" && c.body.user_id === "U2"))).toBe(true);

    // A direct message to the app reaches the knowledge bot (ADR 0090); without knowledge sources it says so, in the same chat.
    const dms = () => calls.filter((c) => c.method === "chat.postMessage" && c.body.channel === "D2");
    expect(
      (
        await event({
          type: "event_callback",
          team_id: "T1",
          event: { type: "message", channel_type: "im", channel: "D2", user: "U2", text: "How many days of leave?" },
        })
      ).statusCode,
    ).toBe(200);
    expect(await until(() => dms().length === 1)).toBe(true);
    const bot = dms()[0]!.body as { blocks: { type: string; text: string }[] };
    expect(bot.blocks[0]).toMatchObject({ type: "markdown" });
    expect(bot.blocks[0]!.text).toContain("doesn't offer questions about its knowledge");
    // Help needs no AI; the app's own messages and Slack's retries get no answer.
    await event({
      type: "event_callback",
      team_id: "T1",
      event: { type: "message", channel_type: "im", channel: "D2", user: "U2", text: "help" },
    });
    expect(await until(() => dms().length === 2)).toBe(true);
    expect((dms()[1]!.body as { blocks: { text: string }[] }).blocks[0]!.text).toContain(
      "I’m an AI assistant. Ask me anything",
    );
    await event({
      type: "event_callback",
      team_id: "T1",
      event: { type: "message", channel_type: "im", channel: "D2", user: "U2", bot_id: "B1", text: "echo" },
    });
    await new Promise((r) => setTimeout(r, 200));
    expect(dms()).toHaveLength(2);
    expect(
      (await event({ type: "event_callback", team_id: "T1", event: { type: "app_uninstalled" } })).statusCode,
    ).toBe(200);
    expect(((await call("GET", "/v1/admin/slack", owner.token)).json().slack as SlackInstallView).installed).toBeNull();
    expect(((await call("GET", "/v1/me/delivery", learner.token)).json().delivery as MyDeliveryView).effective).toBe(
      "email",
    );

    // Removing it here revokes the token at Slack.
    const again = new URL((await call("POST", "/v1/admin/slack/install", owner.token)).json().url).searchParams.get(
      "state",
    )!;
    await ctx.app.inject({
      method: "GET",
      url: `/v1/slack/oauth/callback?code=good-code&state=${encodeURIComponent(again)}`,
    });
    expect((await call("DELETE", "/v1/admin/slack", owner.token)).statusCode).toBe(200);
    expect(calls.at(-1)!.method).toBe("auth.revoke");
  });
});
