import { createServer, request, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createServer as createTlsServer } from "node:https";
import { connect, type AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, MaterialLinkFound } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { FETCH_AGENT } from "../src/commons/fetch.js";
import { fetchPage } from "../src/community/previews.js";
import { LINK_AGENT } from "../src/proxies/linked.js";
import { operationPeriod } from "../src/time/operation.js";
import { inPeriodSql } from "../src/time/sql.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/** A self-signed certificate for 127.0.0.1, for the site read over TLS through the proxy's tunnel (tests only). */
const CERT = `-----BEGIN CERTIFICATE-----
MIIBkDCCATagAwIBAgIUJyZHLV9asqXLOVN3PfGF3EdztyAwCgYIKoZIzj0EAwIw
FDESMBAGA1UEAwwJMTI3LjAuMC4xMCAXDTI2MTEwMTA5MTkyNloYDzIxMjYxMDA4
MDkxOTI2WjAUMRIwEAYDVQQDDAkxMjcuMC4wLjEwWTATBgcqhkjOPQIBBggqhkjO
PQMBBwNCAATqqjT1Eqm7+1lozXrdhSeCzouUBl3Y1hHGZqbBDaI32jFyy6rkeX9l
SR7FYOE+iMDrfaUDe0mMmyqKuOt0yjXpo2QwYjAdBgNVHQ4EFgQUAeqocdb2xK4m
j7+YyMqC0ItGVP0wHwYDVR0jBBgwFoAUAeqocdb2xK4mj7+YyMqC0ItGVP0wDwYD
VR0RBAgwBocEfwAAATAPBgNVHRMBAf8EBTADAQH/MAoGCCqGSM49BAMCA0gAMEUC
IQCed2YJACqmHjxHzx4Qh9ZNBNQe+bUINlF41l3rRm4sIwIgTtpMz6xdqjUSJO6B
ZkSirRAjkrEZHAMVb/qM84Splys=
-----END CERTIFICATE-----
`;
const KEY = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgv6b1Kg/PWuNSyUab
k0V3tU8ntpZleOO/nD+Gt1SVU3OhRANCAATqqjT1Eqm7+1lozXrdhSeCzouUBl3Y
1hHGZqbBDaI32jFyy6rkeX9lSR7FYOE+iMDrfaUDe0mMmyqKuOt0yjXp
-----END PRIVATE KEY-----
`;

/** Local ports of the proxy's tunnels: the TLS site lets those in, everything else gets a 403. */
const tunnelled = new Set<number>();
const seen: { auth?: string; agent?: string; target: string; at: number }[] = [];
/** The gap between two reads of one host through a proxy: 10 s on a server, shorter here (the tests check it holds). */
const GAP = 400;

/**
 * A site that blocks the server's address (403) and lets the proxy in. robots.txt keeps /private
 * for itself; /gone is withheld for legal reasons (451), which the proxy mustn't get round.
 */
function site(viaProxy: (req: IncomingMessage) => boolean) {
  return (req: IncomingMessage, res: ServerResponse) => {
    if (req.url === "/robots.txt")
      return (res.writeHead(200, { "content-type": "text/plain" }), res.end("User-agent: *\nDisallow: /private\n"));
    if (req.url === "/.well-known/tdmrep.json") return (res.writeHead(404), res.end());
    if (req.url === "/gone") return (res.writeHead(451), res.end());
    if (!viaProxy(req)) return (res.writeHead(403), res.end("blocked"));
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(
      `<html lang="en"><head><title>Hosting blocks</title></head><body><main><h1>Blocks</h1><p>Some sites refuse the address ranges of hosting providers, whatever the request asks for.</p></main></body></html>`,
    );
  };
}

let plain: Server;
let secure: Server;
let proxy: Server;
let ctx: TestContext;
let owner: AuthResponse;
const port = (s: Server) => (s.address() as AddressInfo).port;
const listen = (s: Server) => new Promise<void>((r) => s.listen(0, "127.0.0.1", r));

beforeAll(async () => {
  plain = createServer(site((req) => req.headers["x-via-proxy"] === "1"));
  secure = createTlsServer(
    { cert: CERT, key: KEY },
    site((req) => tunnelled.has(req.socket.remotePort ?? 0)),
  );
  // An http proxy: plain pages by their full address (forwarded with a mark), TLS pages through CONNECT.
  proxy = createServer((req, res) => {
    seen.push({
      auth: req.headers["proxy-authorization"],
      agent: req.headers["user-agent"],
      target: req.url ?? "",
      at: Date.now(),
    });
    const target = new URL(req.url ?? "");
    const headers = { ...req.headers, "x-via-proxy": "1" };
    delete headers["proxy-authorization"];
    const out = request(
      {
        host: target.hostname,
        port: target.port,
        path: `${target.pathname}${target.search}`,
        method: req.method,
        headers,
      },
      (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      },
    );
    out.on("error", () => (res.writeHead(502), res.end()));
    out.end();
  });
  proxy.on("connect", (req: IncomingMessage, client, head: Buffer) => {
    seen.push({
      auth: req.headers["proxy-authorization"],
      agent: req.headers["user-agent"],
      target: `CONNECT ${req.url}`,
      at: Date.now(),
    });
    const [host, p] = (req.url ?? "").split(":");
    const up = connect(Number(p), host!, () => {
      tunnelled.add(up.localPort ?? 0);
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      up.write(head);
      up.pipe(client);
      client.pipe(up);
    });
    up.on("error", () => client.destroy());
  });
  await Promise.all([listen(plain), listen(secure), listen(proxy)]);
  const cfg = loadConfig();
  ctx = await createTestApp({
    ai: { ...cfg.ai, fallback: null },
    commons: {
      ...cfg.commons,
      fetch: { ...cfg.commons.fetch, allowPrivate: true, ca: CERT, proxyHostGapMs: GAP },
      workers: 0,
    },
  });
  owner = await signup(ctx.app);
}, 60_000);
afterAll(async () => {
  await ctx.services.sql`delete from platform_proxy_uses`;
  await ctx.services.sql`delete from platform_proxies`;
  await ctx.services.sql`update platform_proxy_settings set areas = '{commons}'`;
  await ctx.close();
  for (const s of [plain, secure, proxy]) s.close();
});

/** The admin console keeps the proxies; the portal's service reads and uses them. */
const proxies = () => ctx.services.proxies;
const sql = () => ctx.services.sql;
/** The service keeps what it read for a minute; the console's writes reach it when it reads again. */
const forget = () => {
  (proxies() as unknown as { kept: unknown }).kept = null;
};
/** What the console's insert does (sealed address, its host, the next place in the order). */
const add = async (body: { name: string; url: string; monthlyRequests?: number }) => {
  const url = new URL(body.url);
  const [row] = await sql()<{ id: string }[]>`
    insert into platform_proxies (name, enabled, proxy_url, proxy_host, monthly_requests, position)
    values (${body.name}, true, ${ctx.services.kms.sealSecret(url.toString())}, ${`${url.hostname}:${url.port}`}, ${body.monthlyRequests ?? 1000},
      (select coalesce(max(position), 0) + 1 from platform_proxies))
    returning id`;
  forget();
  return row!.id;
};
const view = async () => {
  // The platform's month, as the code counts it (ADR 0535, stage 1).
  const used = await sql()<{ proxyId: string; n: number }[]>`
    select proxy_id, count(*)::int as n from platform_proxy_uses where ${inPeriodSql(sql(), "at", operationPeriod("month"))} and proxy_id is not null group by proxy_id`;
  const list = await sql()<
    { id: string; name: string; enabled: boolean; host: string; monthlyRequests: number }[]
  >`select id, name, enabled, proxy_host as host, monthly_requests from platform_proxies order by position, updated_at`;
  const [s] = await sql()<{ areas: string[] }[]>`select areas from platform_proxy_settings`;
  const recent = await sql()<{ area: string; proxy: string | null; reason: string; outcome: string }[]>`
    select u.area, p.name as proxy, u.reason, u.outcome
    from platform_proxy_uses u left join platform_proxies p on p.id = u.proxy_id order by u.at desc limit 30`;
  return {
    proxies: list.map((p) => ({ ...p, usedThisMonth: used.find((u) => u.proxyId === p.id)?.n ?? 0 })),
    areas: s?.areas ?? [],
    recent,
  };
};
let working: string;

describe("the platform's proxies for blocked addresses (ADR 0169, 0207)", () => {
  it("keep their address sealed and show only its host", async () => {
    working = await add({
      name: "ISP Frankfurt",
      url: `http://reader:s3cret@127.0.0.1:${port(proxy)}`,
      monthlyRequests: 100,
    });
    const listed = await view();
    expect(JSON.stringify(listed)).not.toContain("s3cret");
    expect(listed.proxies).toEqual([
      expect.objectContaining({
        id: working,
        name: "ISP Frankfurt",
        enabled: true,
        host: `127.0.0.1:${port(proxy)}`,
        monthlyRequests: 100,
        usedThisMonth: 0,
      }),
    ]);
    const [row] = await ctx.services.sql<
      { proxyUrl: Buffer }[]
    >`select proxy_url from platform_proxies where id = ${working}`;
    expect(row!.proxyUrl.toString("utf8")).not.toContain("s3cret");
    expect((await view()).areas).toEqual(["commons"]);
  });

  it("reads a blocked page through it, with the site's rules read again and our own User-Agent, and logs each use", async () => {
    const store = ctx.services.commons.store;
    const auth = `Basic ${Buffer.from("reader:s3cret").toString("base64")}`;

    // A plain page: asked of the proxy by its full address, robots.txt first.
    const started = Date.now();
    const http = await store.readOnce(`http://127.0.0.1:${port(plain)}/page`, { language: "en" });
    expect(http).toMatchObject({ viaProxy: true, title: "Hosting blocks" });
    expect(seen.map((s) => s.target)).toContain(`http://127.0.0.1:${port(plain)}/robots.txt`);
    expect(seen.every((s) => s.auth === auth && s.agent === FETCH_AGENT)).toBe(true);

    // A TLS page: through a tunnel, so the proxy sees no content. One read per host per gap: the same host
    // again waits for it.
    const tls = await store.readOnce(`https://127.0.0.1:${port(secure)}/page`, { language: "en" });
    expect(tls).toMatchObject({ viaProxy: true });
    const tunnel = seen.find((s) => s.target === `CONNECT 127.0.0.1:${port(secure)}`);
    expect(tunnel).toBeDefined();
    expect(tunnel!.at - started).toBeGreaterThanOrEqual(GAP - 5);

    // What robots.txt keeps for itself, and what a site withholds for legal reasons, aren't read through it.
    const before = seen.length;
    expect(await store.readOnce(`http://127.0.0.1:${port(plain)}/private`, { language: "en" })).toBeNull();
    expect(await store.readOnce(`http://127.0.0.1:${port(plain)}/gone`, { language: "en" })).toBeNull();
    expect(seen.length).toBe(before);

    const v = await view();
    expect(v.proxies[0]!.usedThisMonth).toBe(2);
    expect(v.recent.map((u) => [u.area, u.proxy, u.reason, u.outcome])).toEqual([
      ["commons", "ISP Frankfurt", "403", "200"],
      ["commons", "ISP Frankfurt", "403", "200"],
    ]);
  }, 40_000);

  it("tries the next proxy when the first can't reach the site", async () => {
    const broken = await add({ name: "Broken", url: "http://u:p@127.0.0.1:1" });
    await sql()`update platform_proxies set position = 0 where id = ${broken}`;
    forget();
    expect((await view()).proxies.map((p) => p.id)).toEqual([broken, working]);
    const r = await ctx.services.commons.store.readOnce(`http://127.0.0.1:${port(plain)}/second`, { language: "en" });
    expect(r).toMatchObject({ viaProxy: true });
    const v = await view();
    expect(v.recent[0]).toMatchObject({ proxy: "ISP Frankfurt", outcome: "200" });
    expect(v.recent[1]).toMatchObject({ proxy: "Broken" });
    await sql()`delete from platform_proxies where id = ${broken}`;
    forget();
    expect((await view()).proxies).toHaveLength(1);
  }, 40_000);

  it("reads a material's shop page and a link preview through it only where those areas use it", async () => {
    const page = `http://127.0.0.1:${port(plain)}/page`;
    const lookup = async () =>
      (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/material-pictures/from-link",
          headers: bearer(owner.token),
          payload: { url: page },
        })
      ).json().found as MaterialLinkFound;
    expect((await lookup()).title).toBeNull();
    expect(await fetchPage(page, true, ctx.services.proxies.area("previews"))).toBeNull();

    await sql()`update platform_proxy_settings set areas = ${["commons", "materials", "previews"]}`;
    forget();
    expect((await view()).areas).toEqual(["commons", "materials", "previews"]);
    const before = seen.length;
    expect((await lookup()).title).toBe("Hosting blocks");
    expect(seen.slice(before).every((s) => s.agent === LINK_AGENT)).toBe(true);
    expect((await fetchPage(page, true, ctx.services.proxies.area("previews")))?.html).toContain("Hosting blocks");
    expect((await view()).recent.slice(0, 2).map((u) => u.area)).toEqual(["previews", "materials"]);
  }, 40_000);

  it("stops at its monthly number of requests", async () => {
    await sql()`update platform_proxies set monthly_requests = 2 where id = ${working}`;
    forget();
    const before = seen.length;
    // Without the proxy the site's 403 stands: the page can't be read.
    expect(
      await ctx.services.commons.store.readOnce(`http://127.0.0.1:${port(plain)}/other`, { language: "en" }),
    ).toBeNull();
    expect(seen.length).toBe(before);
  });
});
