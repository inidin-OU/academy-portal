import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import {
  allowedSource,
  fetchPreview,
  keyOf,
  MAX_BYTES,
  type MediaProxyOptions,
  type MediaScope,
  type ProxyFetch,
} from "../src/media/proxy.js";
import { addUser, bearer, createTestApp, platformAccountSession, signup, type TestContext } from "./helpers.js";

/** Providers' preview pictures and sounds through the API, never from the provider's host (ADR 0336). */

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("fake png")]);
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(32)]);
const prod: MediaProxyOptions = { apiUrl: "https://api.academy.test", secret: "s".repeat(40), hosts: [] };

describe("which addresses the proxy fetches", () => {
  it("takes the providers' own hosts and their subdomains, https only", () => {
    for (const ok of [
      "https://files2.heygen.ai/avatar/a.webp",
      "https://resource.heygen.com/v.mp3",
      "https://cdn.liveavatar.com/p.jpg",
      "https://images.pexels.com/photos/1/pexels-photo-1.jpeg?w=350",
      "https://pixabay.com/get/abc.jpg",
      "https://cdn.pixabay.com/photo/1.jpg",
      "https://assets.synthesia.io/t.png",
    ])
      expect(allowedSource(ok, prod), ok).not.toBeNull();
  });

  it("refuses any other host, plain http, sign-in, own ports and every IP address", () => {
    for (const bad of [
      "http://files2.heygen.ai/a.jpg",
      "https://evil-heygen.ai/a.jpg",
      "https://heygen.ai.evil.example/a.jpg",
      "https://example.com/a.jpg",
      "https://user:pw@files2.heygen.ai/a.jpg",
      "https://files2.heygen.ai:8443/a.jpg",
      "https://169.254.169.254/latest/meta-data/",
      "https://10.0.0.5/a.jpg",
      "https://[::1]/a.jpg",
      "https://8.8.8.8/a.jpg",
      "javascript:alert(1)",
      "not an address",
    ])
      expect(allowedSource(bad, prod), bad).toBeNull();
  });

  it("takes the hosts the operator added, with or without *.", () => {
    const opts = { ...prod, hosts: ["*.cloudfront.example", "media.provider.example"] };
    expect(allowedSource("https://d1.cloudfront.example/a.jpg", opts)).not.toBeNull();
    expect(allowedSource("https://media.provider.example/a.jpg", opts)).not.toBeNull();
    expect(allowedSource("https://other.provider.example/a.jpg", opts)).toBeNull();
  });

  it("refuses names that point inward when it connects", async () => {
    // localhost on the list: the name resolves to 127.0.0.1, which the connection refuses.
    const got = await fetchPreview("https://localhost/a.png", "image", { ...prod, hosts: ["localhost"] });
    expect(got).toMatchObject({ ok: false, status: 502 });
  });
});

describe("what comes back", () => {
  const answer = (status: number, body: Buffer | string, headers: Record<string, string> = {}): Response =>
    new Response(typeof body === "string" ? body : new Uint8Array(body), { status, headers });
  const via =
    (map: Record<string, () => Response>): ProxyFetch =>
    async (url) =>
      (map[url.toString()] ?? (() => answer(404, "")))();

  it("hands over a picture or a sound recognised by its first bytes", async () => {
    const f = via({
      "https://files2.heygen.ai/a.png": () => answer(200, PNG, { "content-type": "text/html" }),
      "https://files2.heygen.ai/v.mp3": () => answer(200, MP3),
    });
    expect(await fetchPreview("https://files2.heygen.ai/a.png", "image", prod, f)).toMatchObject({
      ok: true,
      type: "image/png",
    });
    expect(await fetchPreview("https://files2.heygen.ai/v.mp3", "audio", prod, f)).toMatchObject({
      ok: true,
      type: "audio/mpeg",
    });
    // A sound asked for as a picture, and the other way round.
    expect(await fetchPreview("https://files2.heygen.ai/v.mp3", "image", prod, f)).toMatchObject({
      ok: false,
      status: 415,
    });
    expect(await fetchPreview("https://files2.heygen.ai/a.png", "audio", prod, f)).toMatchObject({
      ok: false,
      status: 415,
    });
  });

  it("refuses pages, scripts and SVG whatever their header says", async () => {
    const f = via({
      "https://files2.heygen.ai/x.jpg": () =>
        answer(200, "<html><script>alert(1)</script></html>", { "content-type": "image/jpeg" }),
      "https://files2.heygen.ai/x.svg": () =>
        answer(200, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', {
          "content-type": "image/svg+xml",
        }),
    });
    expect(await fetchPreview("https://files2.heygen.ai/x.jpg", "image", prod, f)).toMatchObject({
      ok: false,
      status: 415,
    });
    expect(await fetchPreview("https://files2.heygen.ai/x.svg", "image", prod, f)).toMatchObject({
      ok: false,
      status: 415,
    });
  });

  it("refuses what is larger than the limit, said or sent", async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(MAX_BYTES.image)]);
    const f = via({
      "https://files2.heygen.ai/said.png": () => answer(200, PNG, { "content-length": String(MAX_BYTES.image + 1) }),
      "https://files2.heygen.ai/sent.png": () => answer(200, big),
    });
    expect(await fetchPreview("https://files2.heygen.ai/said.png", "image", prod, f)).toMatchObject({
      ok: false,
      status: 413,
    });
    expect(await fetchPreview("https://files2.heygen.ai/sent.png", "image", prod, f)).toMatchObject({
      ok: false,
      status: 413,
    });
  });

  it("follows a redirect only to a provider host, checked again", async () => {
    const f = via({
      "https://files2.heygen.ai/moved.png": () => answer(302, "", { location: "https://resource.heygen.ai/a.png" }),
      "https://resource.heygen.ai/a.png": () => answer(200, PNG),
      "https://files2.heygen.ai/away.png": () =>
        answer(302, "", { location: "http://169.254.169.254/latest/meta-data/" }),
      "https://files2.heygen.ai/elsewhere.png": () => answer(301, "", { location: "https://example.com/a.png" }),
    });
    expect(await fetchPreview("https://files2.heygen.ai/moved.png", "image", prod, f)).toMatchObject({ ok: true });
    expect(await fetchPreview("https://files2.heygen.ai/away.png", "image", prod, f)).toMatchObject({
      ok: false,
      status: 502,
    });
    expect(await fetchPreview("https://files2.heygen.ai/elsewhere.png", "image", prod, f)).toMatchObject({
      ok: false,
      status: 502,
    });
  });
});

describe("the media proxy route", () => {
  let server: Server;
  let ctx: TestContext;
  let base = "";
  const asked: IncomingMessage["headers"][] = [];
  let owner: AuthResponse & { slug: string };
  let other: AuthResponse & { slug: string };
  let mine: MediaScope;
  let theirs: MediaScope;

  beforeAll(async () => {
    server = createServer((req, res) => {
      asked.push(req.headers);
      if (req.url === "/pic.png")
        return res.writeHead(200, { "content-type": "image/png", "set-cookie": "provider=1" }).end(PNG);
      if (req.url === "/page.html") return res.writeHead(200, { "content-type": "image/png" }).end("<html></html>");
      res.writeHead(404).end();
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    ctx = await createTestApp({ mediaProxy: { hosts: ["127.0.0.1"], allowHttp: true, allowPrivate: true } });
    owner = await signup(ctx.app);
    other = await signup(ctx.app);
    mine = { tenantId: owner.user.tenantId };
    theirs = { tenantId: other.user.tenantId };
  }, 60_000);
  afterAll(async () => {
    await ctx.close();
    server.close();
  });

  const path = (u: string) => new URL(u).pathname;
  const get = (url: string, token?: string, headers: Record<string, string> = {}) =>
    ctx.app.inject({ method: "GET", url, headers: { ...headers, ...(token ? bearer(token) : {}) } });

  it("hands out our addresses for provider ones only, and serves the file to a signed-in person", async () => {
    const [pic, page, elsewhere, internal, nothing] = await ctx.services.mediaProxy.addresses(
      [
        `${base}/pic.png`,
        `${base}/page.html`,
        "https://example.com/a.png",
        "https://169.254.169.254/latest/meta-data/",
        null,
      ],
      "image",
      mine,
    );
    expect(pic).toMatch(new RegExp(`^${ctx.config.cell.apiUrl}/v1/media-proxy/[A-Za-z0-9_-]{43}$`));
    expect(pic).not.toContain("127.0.0.1:" + new URL(base).port + "/pic");
    expect([elsewhere, internal, nothing]).toEqual([null, null, null]);
    // The same address gets the same key; ours stays ours.
    expect(await ctx.services.mediaProxy.addresses([`${base}/pic.png`, pic], "image", mine)).toEqual([pic, pic]);

    const res = await get(path(pic!), owner.token, { cookie: "session=secret" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("image/png");
    expect(res.rawPayload.equals(PNG)).toBe(true);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-security-policy"]).toBe("default-src 'none'; sandbox");
    expect(res.headers["cache-control"]).toBe("private, max-age=86400");
    // Beside the CORS header, not instead of it.
    expect(res.headers.vary).toBe("Origin, authorization");
    // Nothing of the browser's goes to the provider, nothing of the provider's comes back.
    expect(asked.at(-1)!.cookie).toBeUndefined();
    expect(asked.at(-1)!.authorization).toBeUndefined();
    expect(res.headers["set-cookie"]).toBeUndefined();

    expect((await get(path(page!), owner.token)).statusCode).toBe(415);
  });

  it("answers only signed-in people: 401 without sign-in, also when the file is in the cache", async () => {
    const [pic] = await ctx.services.mediaProxy.addresses([`${base}/pic.png`], "image", mine);
    expect((await get(path(pic!), owner.token)).statusCode).toBe(200);
    const before = asked.length;
    const anonymous = await get(path(pic!));
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.rawPayload.equals(PNG)).toBe(false);
    expect((await get(path(pic!), "not-a-token")).statusCode).toBe(401);
    expect(asked.length).toBe(before);
  });

  it("serves a key only to its own organisation: another one's is unknown, also from the cache", async () => {
    const [pic] = await ctx.services.mediaProxy.addresses([`${base}/pic.png`], "image", mine);
    const [theirPic] = await ctx.services.mediaProxy.addresses([`${base}/pic.png`], "image", theirs);
    // The same provider address, another key per organisation.
    expect(theirPic).not.toBe(pic);
    expect((await get(path(pic!), owner.token)).statusCode).toBe(200);
    expect((await get(path(pic!), other.token)).statusCode).toBe(404);
    expect((await get(path(theirPic!), owner.token)).statusCode).toBe(404);
    expect((await get(path(theirPic!), other.token)).statusCode).toBe(200);
    // Anyone of the organisation sees it; a session without an organisation doesn't.
    const learner = await addUser(ctx.app, owner, "student");
    expect((await get(path(pic!), learner.token)).statusCode).toBe(200);
    const account = await platformAccountSession(ctx);
    expect((await get(path(pic!), account.token)).statusCode).toBe(404);
  });

  it("opens the platform's keys for everyone signed in", async () => {
    const [pic] = await ctx.services.mediaProxy.addresses([`${base}/pic.png`], "image", { tenantId: null });
    expect((await get(path(pic!))).statusCode).toBe(401);
    expect((await get(path(pic!), owner.token)).statusCode).toBe(200);
    expect((await get(path(pic!), (await platformAccountSession(ctx)).token)).statusCode).toBe(200);
  });

  it("refuses access tokens: the previews are for the web app", async () => {
    const [pic] = await ctx.services.mediaProxy.addresses([`${base}/pic.png`], "image", mine);
    const u = owner.user;
    const viaToken = ctx.app.jwt.sign({
      sub: u.id,
      tid: u.tenantId,
      roles: u.roles,
      name: u.name,
      email: u.email,
      via: "access_token",
    });
    expect((await get(path(pic!), viaToken)).statusCode).toBe(403);
  });

  it("keeps our address only for its own organisation, and gives a deck the provider's address back", async () => {
    const [pic] = await ctx.services.mediaProxy.addresses([`${base}/pic.png`], "image", mine);
    // Another organisation's address isn't carried along (a deck brought from elsewhere).
    expect(await ctx.services.mediaProxy.addresses([pic], "image", theirs)).toEqual([null]);
    expect(await ctx.services.mediaProxy.addresses([pic], "audio", mine)).toEqual([null]);
    expect(await ctx.services.mediaProxy.sourceOf(pic!, "image", mine)).toBe(`${base}/pic.png`);
    expect(await ctx.services.mediaProxy.sourceOf(pic!, "image", theirs)).toBeNull();
    expect(
      await ctx.services.mediaProxy.sourceOf(`${ctx.config.cell.apiUrl}/v1/media-proxy/not-a-key`, "image", mine),
    ).toBeNull();
    expect(await ctx.services.mediaProxy.sourceOf("https://example.com/a.png", "image", mine)).toBeNull();
  });

  it("knows only the keys it handed out: no address from the browser", async () => {
    expect((await get("/v1/media-proxy/not-a-key", owner.token)).statusCode).toBe(404);
    // A well-formed key the API never made (for an address it never got).
    const forged = keyOf("another-secret-0123456789abcdef0123", "image", `${base}/pic.png`, mine);
    expect((await get(`/v1/media-proxy/${forged}`, owner.token)).statusCode).toBe(404);
    expect(
      (await get(`/v1/media-proxy/${forged}?url=${encodeURIComponent(`${base}/pic.png`)}`, owner.token)).statusCode,
    ).toBe(404);
    expect((await get(`/v1/media-proxy?url=${encodeURIComponent(`${base}/pic.png`)}`, owner.token)).statusCode).toBe(
      404,
    );
  });

  it("hands its addresses out only to signed-in people", async () => {
    for (const url of [
      "/v1/images/search?provider=pexels&q=x",
      "/v1/ai-video/heygen/avatars",
      "/v1/ai-video/heygen/voices",
      "/v1/live-tutor/avatars",
    ]) {
      expect((await ctx.app.inject({ method: "GET", url })).statusCode, url).toBe(401);
    }
  });
});
