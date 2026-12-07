import { createPublicAiTestApp } from "./public-fixtures.js";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CommunityBoard, CommunityTopic } from "@academy/contracts";
import { fetchPage, linksOf, parsePreview } from "../src/community/previews.js";
import { admitPlatformAi, aiDailyLimit, premiumActive, premiumUntil } from "../src/auth/premium.js";
import { addUser, bearer, operatorSession, signup, uniqueSlug, type TestContext } from "./helpers.js";

const KEY = "dl-good-key-1234:fx";
let translated = 0;

/** DeepL double: upper-cases and marks the target language. */
function fakeDeepL(): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const json = (status: number, data: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };
      if (req.headers.authorization !== `DeepL-Auth-Key ${KEY}`) return json(403, { message: "Wrong key" });
      if (req.url === "/v2/usage") return json(200, { character_count: 0, character_limit: 500000 });
      if (req.url === "/v2/translate") {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        translated++;
        return json(200, {
          translations: body.text.map((t: string) => ({
            detected_source_language: "EN",
            text: `${body.target_lang}: ${t.replace(/(<x>.*?<\/x>)|([^<]+)/g, (_m: string, x?: string, p?: string) => x ?? p!.toUpperCase())}`,
          })),
        });
      }
      json(404, { message: "not found" });
    });
  });
}

/** A web page with OpenGraph tags, a redirect to it, and a page that isn't HTML. */
function site(): Server {
  return createServer((req, res) => {
    if (req.url === "/moved") {
      res.writeHead(302, { location: "/page" });
      return res.end();
    }
    if (req.url === "/file") {
      res.writeHead(200, { "content-type": "application/pdf" });
      return res.end("%PDF");
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(
      `<html><head><title>Fallback</title><meta property="og:title" content="Kerning &amp; Laufweite"><meta name="description" content="Wie Abstände wirken."><meta property="og:site_name" content="Typo-Blog"></head><body>x</body></html>`,
    );
  });
}

let ctx: TestContext,
  deepl: Server,
  web: Server,
  webUrl = "";
let admin: AuthResponse,
  member: AuthResponse & { accountId: string },
  owner: AuthResponse & { slug: string },
  trainer: AuthResponse,
  learner: AuthResponse;
const IP = "198.51.100.61";
const call = (
  u: AuthResponse,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  url: string,
  payload?: Record<string, unknown>,
) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(u.token),
    remoteAddress: IP,
    ...(payload === undefined ? {} : { payload }),
  });
const board = async (u: AuthResponse) => (await call(u, "GET", "/v1/community")).json() as CommunityBoard;

beforeAll(async () => {
  deepl = fakeDeepL();
  web = site();
  await new Promise<void>((r) => deepl.listen(0, "127.0.0.1", r));
  await new Promise<void>((r) => web.listen(0, "127.0.0.1", r));
  webUrl = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
  ctx = await createPublicAiTestApp({ deeplUrl: `http://127.0.0.1:${(deepl.address() as AddressInfo).port}` });
  admin = await operatorSession(ctx, uniqueSlug("poster") + "@community.test", IP);
  const email = uniqueSlug("free") + "@community.test";
  member = {
    ...(await operatorSession(ctx, email, IP)),
    accountId: (await ctx.services.sql<{ id: string }[]>`select id from accounts where email = ${email}`)[0]!.id,
  };
  owner = await signup(ctx.app);
  trainer = await addUser(ctx.app, owner, "trainer", IP);
  learner = await addUser(ctx.app, owner, "student", IP);
}, 120000);
afterAll(async () => {
  await ctx?.close();
  deepl?.close();
  web?.close();
});

describe("Premium for the platform's own learners", () => {
  it("counts Premium given by the platform until its end date, and an end date that has passed as free", async () => {
    // The admin console gives Premium by hand with a platform_plans row.
    expect(await premiumActive(ctx.services.sql, member.accountId)).toBe(false);
    await ctx.services
      .sql`insert into platform_plans (account_id, until, note) values (${member.accountId}, '2099-12-31', 'Rechnung 17')`;
    expect(await premiumUntil(ctx.services.sql, member.accountId)).toMatchObject({
      active: true,
      until: "2099-12-31",
      source: "manual",
    });
    await ctx.services.sql`update platform_plans set until = '2020-01-01' where account_id = ${member.accountId}`;
    expect(await premiumActive(ctx.services.sql, member.accountId)).toBe(false);
    await ctx.services.sql`delete from platform_plans where account_id = ${member.accountId}`;
  });

  it("gives the platform's own learners the AI features free, with a fair daily limit", async () => {
    const other = await signup(ctx.app);
    const outside = await addUser(ctx.app, other, "student", IP);
    await ctx.services.sql`update users set external = true where id = ${outside.user.id}`;
    // Not offered by the organisation, no Premium: the platform's learners still get them (on the platform's AI).
    const res = await call(outside, "POST", "/v1/mentor/practice", {
      courseId: "00000000-0000-4000-8000-000000000000",
      count: 2,
    });
    expect(res.statusCode).not.toBe(403);
    expect(["ai_not_enabled", "premium_required"]).not.toContain(res.json().error);
    const [u] = await ctx.services.sql<
      { accountId: string }[]
    >`select account_id from users where id = ${outside.user.id}`;
    const max = await aiDailyLimit(ctx.services.sql);
    for (let i = 0; i < max; i++) await admitPlatformAi(ctx.services.sql, ctx.services.redis, u!.accountId);
    await expect(admitPlatformAi(ctx.services.sql, ctx.services.redis, u!.accountId)).rejects.toMatchObject({
      code: "premium_limit",
    });
  });
});

describe("translating posts", () => {
  it("lets an organisation's members translate with its DeepL key, keeps the translation and drops it on edit", async () => {
    expect((await board(learner)).translate).toBeNull();
    expect((await call(owner, "PUT", "/v1/admin/integrations/deepl", { apiKey: KEY })).statusCode).toBe(200);
    const lang = (await board(learner)).translate;
    expect(lang).toMatch(/^[A-Z]{2}(-[A-Z]{2})?$/);
    const area = (
      await call(owner, "POST", "/v1/community/areas", { kind: "organisation", title: "Übersetzen" })
    ).json().area.id as string;
    const t = (
      await call(trainer, "POST", "/v1/community/topics", {
        areaId: area,
        title: "Hallo",
        body: "Guten Morgen **alle**",
      })
    ).json() as CommunityTopic;
    const post = t.posts[0]!.id;
    const before = translated;
    const first = await call(learner, "POST", `/v1/community/posts/${post}/translate`);
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json()).toMatchObject({ postId: post, lang });
    expect(first.json().body).toContain("GUTEN MORGEN");
    expect(first.json().body).toContain("**");
    expect((await call(learner, "POST", `/v1/community/posts/${post}/translate`)).json().body).toBe(first.json().body);
    expect(translated).toBe(before + 1);
    await call(trainer, "PATCH", `/v1/community/posts/${post}`, { body: "Guten Abend" });
    expect(await ctx.services.sql`select 1 from community_translations where post_id = ${post}`).toHaveLength(0);
    expect((await call(learner, "POST", `/v1/community/posts/${post}/translate`)).json().body).toContain("GUTEN ABEND");
    // Rich posts: text by text, structure kept.
    const doc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Schöne Schrift", marks: [{ type: "bold" }] },
            { type: "text", text: " x()", marks: [{ type: "code" }] },
          ],
        },
      ],
    };
    const rich = (
      await call(trainer, "POST", "/v1/community/topics", { areaId: area, title: "Rich", doc })
    ).json() as CommunityTopic;
    const r = (await call(learner, "POST", `/v1/community/posts/${rich.posts[0]!.id}/translate`)).json();
    const texts = r.doc.content[0].content;
    expect(texts[0]).toMatchObject({ text: `${lang}: SCHÖNE SCHRIFT`, marks: [{ type: "bold" }] });
    expect(texts[1].text).toBe(" x()");
    // The organisation can switch it off.
    expect((await call(learner, "PUT", "/v1/community/settings", { translate: false })).statusCode).toBe(403);
    expect((await call(owner, "PUT", "/v1/community/settings", { translate: false })).json()).toMatchObject({
      translate: false,
    });
    expect((await board(owner)).manage.translate).toBe(false);
    expect((await board(learner)).translate).toBeNull();
    expect((await call(learner, "POST", `/v1/community/posts/${post}/translate`)).json().error).toBe(
      "community_translate_off",
    );
    await call(owner, "PUT", "/v1/community/settings", { translate: true });
  });

  it("lets the platform's own learners translate with the platform's key, free", async () => {
    const area = (await board(member)).areas.find((a) => a.kind === "general" && a.title === "Fragen zum Lernen")!;
    const t = (
      await call(admin, "POST", "/v1/community/topics", { areaId: area.id, title: "Frage", body: "Wie geht das?" })
    ).json() as CommunityTopic;
    const post = t.posts[0]!.id;
    expect((await board(member)).translate).toBeNull();
    expect((await call(member, "POST", `/v1/community/posts/${post}/translate`)).json().error).toBe(
      "community_translate_off",
    );
    // The admin console keeps the platform's DeepL key sealed in platform_deepl.
    await ctx.services.sql`insert into platform_deepl (id, api_key) values (true, ${ctx.services.kms.sealSecret(KEY)})
      on conflict (id) do update set api_key = excluded.api_key, updated_at = now()`;
    expect((await board(member)).translate).not.toBeNull();
    expect((await call(member, "POST", `/v1/community/posts/${post}/translate`)).json().body).toContain(
      "WIE GEHT DAS?",
    );
    await ctx.services.sql`delete from platform_deepl`;
    expect((await board(member)).translate).toBeNull();
  });
});

describe("link previews", () => {
  it("reads title, description and site of the links in a post, following redirects", async () => {
    const area = (await board(member)).areas.find((a) => a.kind === "general" && a.title === "Fragen zum Lernen")!;
    const t = (
      await call(admin, "POST", "/v1/community/topics", {
        areaId: area.id,
        title: "Links",
        body: `Lest ${webUrl}/moved. Und ${webUrl}/file`,
      })
    ).json() as CommunityTopic;
    const res = await call(member, "GET", `/v1/community/posts/${t.posts[0]!.id}/previews`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().previews).toEqual([
      { url: `${webUrl}/moved`, title: "Kerning & Laufweite", description: "Wie Abstände wirken.", site: "Typo-Blog" },
    ]);
    const [cached] = await ctx.services.sql<
      { ok: boolean }[]
    >`select ok from community_link_previews where url = ${`${webUrl}/file`}`;
    expect(cached?.ok).toBe(false);
  });

  it("refuses private addresses outside tests and finds links in rich posts", async () => {
    expect(await fetchPage(`${webUrl}/page`)).toBeNull();
    expect(await fetchPage("http://localhost:1/")).toBeNull();
    expect(await fetchPage("file:///etc/passwd")).toBeNull();
    expect((await fetchPage(`${webUrl}/page`, true))?.html).toContain("og:title");
    const doc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "hier", marks: [{ type: "link", attrs: { href: "https://example.org/a" } }] },
          ],
        },
      ],
    };
    expect(linksOf("rich", "hier https://example.org/b, javascript:alert(1)", doc)).toEqual([
      "https://example.org/a",
      "https://example.org/b",
    ]);
    expect(parsePreview("https://example.org/", "<title> Nur  Titel </title>")).toEqual({
      url: "https://example.org/",
      title: "Nur Titel",
      description: null,
      site: "example.org",
    });
    expect(parsePreview("https://example.org/", "<p>nichts</p>")).toBeNull();
  });
});
