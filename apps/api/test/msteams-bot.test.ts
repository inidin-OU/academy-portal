import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { exportJWK, SignJWT } from "jose";
import type { AuthResponse, DocumentMetaInput, TeamsAppView } from "@academy/contracts";
import { hashConnectorToken } from "../src/knowledge/connectors.js";
import { resolvePerson } from "../src/knowledge/principals.js";
import { addUser, bearer, createTestApp, offerAiToLearners, signup, waitMs, type TestContext } from "./helpers.js";

let ctx: TestContext;
let microsoft: Server;
let base = "";
const txt = new Map<string, string[]>();
const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
/** What the bot posted through the connector, per conversation. */
const posted: { conversation: string; body: { type: string; text?: string } }[] = [];
/** Who the connector says a chat member is. */
const roster = new Map<string, { email: string; aadObjectId: string }>();
const quiet = { warn() {}, error() {} };
const BF = "https://api.botframework.com";

beforeAll(async () => {
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: "bf1", alg: "RS256", use: "sig" };
  microsoft = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
    });
    req.on("end", () => {
      const url = new URL(req.url!, "http://x");
      const json = (status: number, b: unknown) =>
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(b));
      if (url.pathname === "/bf/keys") return json(200, { keys: [jwk] });
      if (url.pathname.endsWith("/oauth2/v2.0/token")) {
        // The connector token is asked for with the Bot Framework's scope.
        return new URLSearchParams(raw).get("scope") === "https://api.botframework.com/.default"
          ? json(200, { access_token: "bot-token", expires_in: 3600 })
          : json(400, {});
      }
      if (req.headers.authorization !== "Bearer bot-token") return json(401, {});
      const member = /^\/v3\/conversations\/([^/]+)\/members\/([^/]+)$/.exec(url.pathname);
      if (member) {
        const m = roster.get(decodeURIComponent(member[2]!));
        return m ? json(200, { id: member[2], ...m, userPrincipalName: m.email }) : json(404, {});
      }
      const activities = /^\/v3\/conversations\/([^/]+)\/activities$/.exec(url.pathname);
      if (activities && req.method === "POST") {
        posted.push({ conversation: decodeURIComponent(activities[1]!), body: JSON.parse(raw) });
        return json(201, { id: `r-${posted.length}` });
      }
      return json(404, {});
    });
  });
  await new Promise<void>((resolve) => microsoft.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(microsoft.address() as AddressInfo).port}`;
  ctx = await createTestApp({
    msGraph: { loginUrl: base, graphUrl: base },
    msBot: { keysUrl: `${base}/bf/keys`, issuer: BF, serviceHosts: [new URL(base).host] },
  });
  ctx.services.dns.resolveTxt = async (name) => {
    const v = txt.get(name);
    if (!v) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
    return v.map((x) => [x]);
  };
});
afterAll(async () => {
  await ctx.close();
  microsoft.closeAllConnections();
  await new Promise((r) => microsoft.close(r));
});

const call = (u: AuthResponse, method: "GET" | "PUT" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const until = async (pred: () => boolean) => {
  for (let i = 0; i < waitMs(5000) / 20 && !pred(); i++) await new Promise((r) => setTimeout(r, 20));
  return pred();
};

/** An organisation with a Microsoft sign-in, salary bands only HR may read and holiday rules for everyone. */
async function organisation() {
  const owner = await signup(ctx.app);
  const tenantId = owner.user.tenantId;
  // Learners may ask the knowledge too (staff always may).
  await ctx.services
    .sql`update tenants set knowledge_sources = true, knowledge_for_learners = true where id = ${tenantId}`;
  await offerAiToLearners(ctx.app, owner);
  const directoryId = randomUUID();
  const clientId = randomUUID();
  const c = (
    await call(owner, "POST", "/v1/admin/sso/connections", {
      provider: "microsoft",
      name: "Entra",
      directoryId,
      clientId,
      clientSecret: "secret-1234",
    })
  ).json().connection;
  const domain = `${owner.slug}.test`;
  const record = (await call(owner, "POST", `/v1/admin/sso/connections/${c.id}/domains`, { domain })).json().connection
    .domains[0].record;
  txt.set(record.name, [record.value]);
  await call(owner, "POST", `/v1/admin/sso/connections/${c.id}/domains/${domain}/verify`);
  await ctx.services.sql`update sso_connections set active = true where id = ${c.id}`;

  const token = `ck_${randomBytes(16).toString("hex")}`;
  const [connector] = await ctx.services.sql<{ id: string }[]>`
    insert into knowledge_connectors (tenant_id, name, mode, connector_type, token_hash, token_prefix)
    values (${tenantId}, 'SharePoint', 'customer', 'academy.sharepoint', ${hashConnectorToken(token)}, ${token.slice(0, 7)}) returning id`;
  const [source] = await ctx.services.sql<{ id: string }[]>`
    insert into knowledge_sources (tenant_id, connector_id, name, settings) values (${tenantId}, ${connector!.id}, 'Intranet', '{}') returning id`;
  const documents: (DocumentMetaInput & { text: string })[] = [
    {
      externalId: "hr",
      path: "/Salary bands",
      title: "Salary bands",
      etag: "1",
      link: "https://intranet.example/salary",
      text: "Salary bands and leave are reviewed every April by HR.",
      access: { readers: [{ kind: "group", system: "entra", id: "group-hr" }] },
    },
    {
      externalId: "all",
      path: "/Holiday rules",
      title: "Holiday rules",
      etag: "1",
      link: "https://intranet.example/holiday",
      text: "Holiday rules: staff take 30 days of leave a year.",
      access: { readers: [{ kind: "everyone", system: "org", id: "org" }] },
    },
  ];
  await ctx.app.inject({
    method: "POST",
    url: `/v1/connector/sources/${source!.id}/documents`,
    headers: { authorization: `Bearer ${token}` },
    payload: { documents: documents.map(({ text: _t, ...d }) => d) },
  });
  const rows = await ctx.services.sql<
    { id: string; externalId: string }[]
  >`select id, external_id from knowledge_documents where source_id = ${source!.id}`;
  for (const d of documents)
    await ctx.services.intake.storeMarkdown(
      tenantId,
      rows.find((r) => r.externalId === d.externalId)!.id,
      `# ${d.title}\n\n${d.text}`,
      "en",
    );
  await ctx.services
    .sql`update knowledge_documents set status = 'ready', analysed_at = now() where source_id = ${source!.id}`;
  const learner = await addUser(ctx.app, owner, "student");
  // The test's own config, with Microsoft's stand-in: a fresh loadConfig() names the real
  // login.microsoftonline.com, which the network guard found this test calling (ADR 0518).
  const config = ctx.config;
  await resolvePerson(
    {
      sql: ctx.services.sql,
      redis: ctx.services.redis,
      keyring: ctx.services.keyring,
      identities: ctx.services.identities,
      cellId: config.cell.id,
      graph: config.msGraph,
      google: config.googleApis,
      log: quiet,
    },
    tenantId,
    learner.user.id,
  );
  return { owner, learner, connectionId: c.id as string, directoryId, clientId };
}

type Org = Awaited<ReturnType<typeof organisation>>;
const botToken = (o: Org, opts: { aud?: string; serviceurl?: string } = {}) =>
  new SignJWT({ serviceurl: opts.serviceurl ?? `${base}/` })
    .setProtectedHeader({ alg: "RS256", kid: "bf1" })
    .setIssuer(BF)
    .setAudience(opts.aud ?? o.clientId)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(keys.privateKey);
const activity = (o: Org, conversation: string, from: string, text: string, kind = "personal") => ({
  type: "message",
  id: `m-${randomUUID()}`,
  text,
  serviceUrl: `${base}/`,
  locale: "en-GB",
  from: { id: from, aadObjectId: `oid-${from}` },
  recipient: { id: "28:bot" },
  conversation: { id: conversation, conversationType: kind, tenantId: o.directoryId },
});
const send = async (o: Org, body: object, token?: string) =>
  ctx.app.inject({
    method: "POST",
    url: "/v1/teams/bot/messages",
    payload: body,
    headers: token === "" ? {} : { authorization: `Bearer ${token ?? (await botToken(o))}` },
  });
const replies = (conversation: string) =>
  posted.filter((p) => p.conversation === conversation && p.body.type === "message");

describe("the knowledge bot in Teams (ADR 0090)", () => {
  it("is part of the Teams app when the organisation switches it on", async () => {
    const o = await organisation();
    const saved = (
      await call(o.owner, "PUT", "/v1/admin/msteams", { connectionId: o.connectionId, activity: false, bot: true })
    ).json().teams as TeamsAppView;
    expect(saved.setup?.bot).toBe(true);
    expect(saved.botEndpoint).toMatch(/\/v1\/teams\/bot\/messages$/);
    const pkg = await ctx.app.inject({
      method: "GET",
      url: "/v1/admin/msteams/package",
      headers: bearer(o.owner.token),
    });
    expect(pkg.rawPayload.toString("latin1")).toContain(`"botId": "${o.clientId}"`);
  });

  it("answers in a personal chat from what the person may read, with links to the sources", async () => {
    const o = await organisation();
    await call(o.owner, "PUT", "/v1/admin/msteams", { connectionId: o.connectionId, activity: false, bot: true });
    roster.set("29:lea", { email: o.learner.user.email, aadObjectId: "oid-29:lea" });

    // Only Microsoft's tokens for this organisation's app.
    expect((await send(o, activity(o, "a:1", "29:lea", "hi"), "")).statusCode).toBe(401);
    expect(
      (await send(o, activity(o, "a:1", "29:lea", "hi"), await botToken(o, { aud: randomUUID() }))).statusCode,
    ).toBe(401);
    expect(
      (
        await send(
          o,
          activity(o, "a:1", "29:lea", "hi"),
          await botToken(o, { serviceurl: "https://elsewhere.example/" }),
        )
      ).statusCode,
    ).toBe(401);

    expect((await send(o, activity(o, "a:1", "29:lea", "How many days of leave do staff take?"))).statusCode).toBe(202);
    expect(await until(() => replies("a:1").length === 1)).toBe(true);
    const text = replies("a:1")[0]!.body.text!;
    expect(text).toContain("[Holiday rules](https://intranet.example/holiday)");
    // Salary bands are HR's: never cited for someone outside HR.
    expect(text).not.toContain("Salary bands");
    // Written by the AI, and labelled so (Art. 50 (1) AI Act).
    expect(text.trimEnd().endsWith("_AI answer_")).toBe(true);
    expect(posted.some((p) => p.conversation === "a:1" && p.body.type === "typing")).toBe(true);
    // The person is known by their Entra object id from now on, and the chat is a companion conversation.
    const [member] = await ctx.services.sql<
      { userId: string }[]
    >`select user_id from teams_members where aad_object_id = 'oid-29:lea'`;
    expect(member!.userId).toBe(o.learner.user.id);
    const [kept] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from bot_conversations where user_id = ${o.learner.user.id} and channel = 'teams'`;
    expect(kept!.n).toBe(1);

    // "new" starts over; "help" says what the bot does.
    await send(o, activity(o, "a:1", "29:lea", "new"));
    expect(await until(() => replies("a:1").length === 2)).toBe(true);
    expect(replies("a:1")[1]!.body.text).toContain("new conversation");
    // The bot's own messages carry no AI label; its help says it is an AI assistant.
    expect(replies("a:1")[1]!.body.text).not.toContain("_AI answer_");
    await send(o, activity(o, "a:1", "29:lea", "help"));
    expect(await until(() => replies("a:1").length === 3)).toBe(true);
    expect(replies("a:1")[2]!.body.text).toMatch(/^I’m an AI assistant\./);
    const [after] = await ctx.services.sql<
      { n: number }[]
    >`select count(*)::int as n from bot_conversations where user_id = ${o.learner.user.id}`;
    expect(after!.n).toBe(0);
  });

  it("answers nothing from the knowledge in group chats, nor for people it can't place", async () => {
    const o = await organisation();
    await call(o.owner, "PUT", "/v1/admin/msteams", { connectionId: o.connectionId, activity: false, bot: true });
    roster.set("29:max", { email: o.learner.user.email, aadObjectId: "oid-29:max" });
    await send(o, activity(o, "g:1", "29:max", "Salary bands?", "groupChat"));
    expect(await until(() => replies("g:1").length === 1)).toBe(true);
    expect(replies("g:1")[0]!.body.text).toContain("only in a personal chat");

    roster.set("29:eve", { email: "eve@elsewhere.test", aadObjectId: "oid-29:eve" });
    await send(o, activity(o, "a:eve", "29:eve", "Holiday?"));
    expect(await until(() => replies("a:eve").length === 1)).toBe(true);
    expect(replies("a:eve")[0]!.body.text).toContain("don't know you yet");

    // A chat from another directory is not this organisation's.
    await send(o, {
      ...activity(o, "a:x", "29:lea", "Holiday?"),
      conversation: { id: "a:x", conversationType: "personal", tenantId: randomUUID() },
    });
    await new Promise((r) => setTimeout(r, 300));
    expect(replies("a:x")).toHaveLength(0);

    // Switched off: the token no longer finds a bot.
    await call(o.owner, "PUT", "/v1/admin/msteams", { connectionId: o.connectionId, activity: false, bot: false });
    expect((await send(o, activity(o, "a:1", "29:max", "hi"))).statusCode).toBe(401);
  });
});
