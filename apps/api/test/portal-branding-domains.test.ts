// An organisation's own portal domain: DNS proof, activation, TLS checks, the proxy config and the sign-in hand-off
// to the portal. One part of the portal branding tests (see portal-branding.test.ts).
import { randomBytes, createHash } from "node:crypto";
import { createServer } from "node:https";
import { generate } from "selfsigned";
import { beforeAll, afterAll, describe, it, expect } from "vitest";
import type { AuthResponse, BrandingView } from "@academy/contracts";
import {
  createTestApp,
  signup,
  addUser,
  bearer,
  catalogLearner,
  publishOrganisation,
  type TestContext,
} from "./helpers.js";
import { createSql, type Tx } from "../src/db/client.js";
import { PortalDirectory } from "../src/cells/portals.js";
import { loadConfig } from "../src/config.js";
import { syncPortalDomains, type PortalDns, type PortalEdge } from "../src/modules/organisation/portal-provision.js";
import {
  caddyPortalConfig,
  nginxPortalConfig,
  opensslHasHybrid,
  verifyPortalHttps,
  waitForPortalHttps,
} from "../src/modules/organisation/portal-edge.js";
let ctx: TestContext;
const config = { ...loadConfig(), webUrl: "https://academy.example.net", corsOrigins: ["https://academy.example.net"] };
const proofs = new Map<string, string>();
const dns: PortalDns = {
  resolveTxt: async (h) => (proofs.has(h) ? [[proofs.get(h)!]] : []),
  addresses: async () => ["93.184.216.34"],
};
const edge: PortalEdge = { provision: async () => {}, retain: async () => {} };
const call = (u: AuthResponse, method: "GET" | "PUT" | "POST" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const path = "/v1/admin/branding";
const settings = {
  enabled: true,
  title: "My Academy",
  primaryColor: "#254166",
  welcome: "Welcome to learning",
  emailFooter: "Learning together",
};
const host = () => "learn-" + randomBytes(6).toString("hex") + ".example.com";
async function domain(u: AuthResponse, hostname = host()) {
  const r = await call(u, "PUT", path + "/domain", { hostname });
  expect(r.statusCode, r.body).toBe(200);
  return r.json<BrandingView>().domain!;
}
async function verified(u: AuthResponse, hostname = host()) {
  const d = await domain(u, hostname);
  proofs.set(d.txtName, d.txtValue);
  const r = await call(u, "POST", path + "/domain/verify");
  expect(r.statusCode, r.body).toBe(200);
  return d;
}
async function ready(u: AuthResponse) {
  const d = await verified(u);
  await syncPortalDomains(ctx.services.sql, ctx.services.portals, config, dns, edge);
  expect((await call(u, "GET", path)).json<BrandingView>().domain?.status).toBe("ready");
  return d;
}
beforeAll(async () => {
  ctx = await createTestApp(config);
  ctx.services.dns.resolveTxt = dns.resolveTxt;
}, 60_000);
afterAll(async () => ctx?.close());
describe("organisation portal branding and domains", () => {
  it("rejects URLs, paths, ports, local hosts and platform domain names", async () => {
    const a = await signup(ctx.app);
    for (const hostname of [
      "https://customer.com",
      "customer.com/a",
      "customer.com:443",
      "*.customer.com",
      "127.0.0.1",
      "a.local",
      "a.internal",
      "academy.example.net",
      "example.net",
      "x.academy.example.net",
      "a.com;touch /tmp/x",
    ]) {
      expect((await call(a, "PUT", path + "/domain", { hostname })).statusCode, hostname).toBe(400);
    }
  });
  it("requires exact DNS proof before requesting TLS; pending guesses cannot reserve someone else's name", async () => {
    const a = await signup(ctx.app),
      b = await signup(ctx.app),
      h = host();
    const da = await domain(a, h);
    const db = await domain(b, h);
    expect((await call(a, "POST", path + "/domain/verify")).statusCode).toBe(409);
    proofs.set(db.txtName, db.txtValue);
    expect((await call(b, "POST", path + "/domain/verify")).statusCode).toBe(200);
    proofs.set(da.txtName, da.txtValue);
    expect((await call(a, "POST", path + "/domain/verify")).statusCode).toBe(409);
    expect(await ctx.services.portals.find(h)).toMatchObject({ tenantId: b.user.tenantId });
    await call(b, "DELETE", path + "/domain");
    proofs.delete(da.txtName);
  });
  it.each(["shared", "separate"])("keeps claims consistent after a rejected %s cell commit", async (mode) => {
    const org = await signup(ctx.app);
    const tid = org.user.tenantId;
    const h = host();
    await domain(org, h);
    const cell = ctx.services.sql;
    const control = mode === "shared" ? cell : createSql(ctx.config.controlDatabaseUrl, { max: 1 });
    const directory = new PortalDirectory(control);
    const failAtCommit = async (tx: Tx) => {
      await tx`create temporary table late_portal_failure
        (id int primary key, parent int references late_portal_failure(id) deferrable initially deferred) on commit drop`;
      await tx`insert into late_portal_failure values (1, 2)`;
    };
    try {
      await expect(
        directory.edit(cell, tid, async (tx) => {
          await tx`update portal_domains set requested=true where tenant_id=${tid}`;
          await failAtCommit(tx);
          return { value: null, change: { hostname: h, cellId: "test-cell" } };
        }),
      ).rejects.toMatchObject({ code: "23503" });
      expect(await directory.find(h)).toBeUndefined();
      expect(await cell`select requested from portal_domains where tenant_id=${tid}`).toMatchObject([
        { requested: false },
      ]);
      await directory.edit(cell, tid, async (tx) => {
        await tx`update portal_domains set requested=true where tenant_id=${tid}`;
        return { value: null, change: { hostname: h, cellId: "test-cell" } };
      });
      await expect(
        directory.edit(cell, tid, async (tx) => {
          await tx`delete from portal_domains where tenant_id=${tid}`;
          await failAtCommit(tx);
          return { value: null, change: { hostname: h } };
        }),
      ).rejects.toMatchObject({ code: "23503" });
      expect(await directory.find(h)).toEqual({ tenantId: tid, cellId: "test-cell" });
      expect(await cell`select requested from portal_domains where tenant_id=${tid}`).toMatchObject([
        { requested: true },
      ]);
    } finally {
      if (control !== cell) await control.end();
    }
  });

  it("does not serve or allow CORS for unverified or unprovisioned domains", async () => {
    const a = await signup(ctx.app),
      d = await domain(a);
    const check = () => ctx.app.inject({ url: "/v1/portal/context?host=" + d.hostname });
    expect((await check()).statusCode).toBe(404);
    proofs.set(d.txtName, d.txtValue);
    await call(a, "POST", path + "/domain/verify");
    expect((await check()).statusCode).toBe(404);
    const r = await ctx.app.inject({ url: "/healthz", headers: { origin: "https://" + d.hostname } });
    expect(r.headers["access-control-allow-origin"]).toBeUndefined();
    await call(a, "DELETE", path + "/domain");
  });
  it("activates only after correct public DNS and a successful certificate/portal probe", async () => {
    const a = await signup(ctx.app);
    await call(a, "PUT", path, settings);
    const d = await ready(a);
    const r = await ctx.app.inject({ url: "/v1/portal/context?host=" + d.hostname });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ custom: true, branding: { tenantId: a.user.tenantId, title: settings.title } });
    // The API under the portal's own domain (ADR 0371): its session cookie is first-party there.
    expect(r.json()).toMatchObject({
      apiUrl: "https://" + d.hostname,
      connectUrls: expect.arrayContaining(["https://" + d.hostname]),
    });
    const cors = await ctx.app.inject({
      method: "OPTIONS",
      url: path,
      headers: { origin: "https://" + d.hostname, "access-control-request-method": "PUT" },
    });
    expect(cors.headers["access-control-allow-origin"]).toBe("https://" + d.hostname);
    expect((await ctx.app.inject({ url: "/v1/portal/probe?host=" + d.hostname })).json()).toMatchObject({
      proof: d.txtValue.split("=")[1],
    });
  });
  it("refuses private/mixed/wrong DNS targets before touching the edge", async () => {
    const a = await signup(ctx.app),
      d = await verified(a);
    let touched = false;
    for (const ips of [["127.0.0.1"], ["93.184.216.34", "10.0.0.1"], ["8.8.8.8"]]) {
      await ctx.services.sql`update portal_domains set checked_at=null where tenant_id=${a.user.tenantId}`;
      await syncPortalDomains(
        ctx.services.sql,
        ctx.services.portals,
        config,
        { ...dns, addresses: async (h) => (h === d.hostname ? ips : ["93.184.216.34"]) },
        {
          ...edge,
          provision: async (h) => {
            if (h === d.hostname) touched = true;
          },
        },
      );
      const v = (await call(a, "GET", path)).json<BrandingView>();
      expect(v.domain).toMatchObject({ status: "error", error: "target", validUntil: null });
      expect(touched).toBe(false);
    }
    await call(a, "DELETE", path + "/domain");
  });
  it("reports TLS failure, retries safely, and withdraws a domain immediately after proof loss", async () => {
    const a = await signup(ctx.app),
      d = await verified(a);
    await syncPortalDomains(ctx.services.sql, ctx.services.portals, config, dns, {
      ...edge,
      provision: async (h) => {
        if (h === d.hostname) throw new Error("wrong certificate");
      },
    });
    expect((await call(a, "GET", path)).json<BrandingView>().domain).toMatchObject({ status: "error", error: "https" });
    await call(a, "POST", path + "/domain/verify");
    await syncPortalDomains(ctx.services.sql, ctx.services.portals, config, dns, edge);
    expect((await call(a, "GET", path)).json<BrandingView>().domain?.status).toBe("ready");
    proofs.delete(d.txtName);
    await syncPortalDomains(ctx.services.sql, ctx.services.portals, config, dns, edge);
    expect((await ctx.app.inject({ url: "/v1/portal/context?host=" + d.hostname })).statusCode).toBe(404);
  });
  it("expires a stale worker lease and cleans up after tenant erasure", async () => {
    const a = await signup(ctx.app),
      d = await ready(a);
    await ctx.services
      .sql`update portal_domains set valid_until=now()-interval '1 second' where tenant_id=${a.user.tenantId}`;
    expect((await ctx.app.inject({ url: "/v1/portal/context?host=" + d.hostname })).statusCode).toBe(404);
    await ctx.services.sql`delete from tenants where id=${a.user.tenantId}`;
    expect((await ctx.app.inject({ url: "/v1/portal/probe?host=" + d.hostname })).statusCode).toBe(404);
    let kept: string[] = [];
    await syncPortalDomains(ctx.services.sql, ctx.services.portals, config, dns, {
      ...edge,
      retain: async (h) => {
        kept = h;
      },
    });
    expect(kept).not.toContain(d.hostname);
  });
  it("hands off only to the current organisation with browser proof, exact origin and single use", async () => {
    const a = await signup(ctx.app),
      other = await signup(ctx.app),
      d = await ready(a);
    const verifier = randomBytes(32).toString("base64url"),
      challenge = createHash("sha256").update(verifier).digest("base64url");
    expect((await call(other, "POST", "/v1/portal/handoff", { hostname: d.hostname, challenge })).statusCode).toBe(403);
    const result = await call(a, "POST", "/v1/portal/handoff", { hostname: d.hostname, challenge });
    expect(result.statusCode, result.body).toBe(200);
    const url = new URL(result.json().url),
      ticket = new URLSearchParams(url.hash.slice(1)).get("ticket")!;
    expect(url.origin).toBe("https://" + d.hostname);
    expect(url.hash).not.toContain(a.token);
    const redeem = () =>
      ctx.app.inject({
        method: "POST",
        url: "/v1/portal/redeem",
        headers: { origin: url.origin },
        payload: { ticket, verifier },
      });
    const concurrent = await Promise.all([redeem(), redeem()]);
    expect(concurrent.map((r) => r.statusCode).sort()).toEqual([200, 401]);
    expect(concurrent.find((r) => r.statusCode === 200)!.json().token).toBe(a.token);
    expect((await redeem()).statusCode).toBe(401);
  });
  it("hands off the web app's cookie session, not its handle, and sets a first-party cookie on the portal's domain", async () => {
    const a = await signup(ctx.app),
      d = await ready(a);
    const web = "https://academy.example.net";
    // The web app keeps the session in a cookie and sends only its handle (ADR 0371).
    const stored = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/cookie-session",
      headers: { ...bearer(a.token), origin: web, "x-academy-slot": "1" },
    });
    expect(stored.statusCode, stored.body).toBe(200);
    const jar = ([stored.headers["set-cookie"]].flat() as string[])
      .find((c) => c.startsWith("__Host-academy_s1="))!
      .split(";")[0]!;
    const verifier = randomBytes(32).toString("base64url"),
      challenge = createHash("sha256").update(verifier).digest("base64url");
    const handoff = await ctx.app.inject({
      method: "POST",
      url: "/v1/portal/handoff",
      headers: { ...bearer("cs.1"), cookie: jar, origin: web },
      payload: { hostname: d.hostname, challenge },
    });
    expect(handoff.statusCode, handoff.body).toBe(200);
    const ticket = new URLSearchParams(new URL(handoff.json().url).hash.slice(1)).get("ticket")!;
    // On the portal's domain the web app asks for a cookie of its own: it gets one, with the session inside.
    const own = "https://" + d.hostname;
    const redeemed = await ctx.app.inject({
      method: "POST",
      url: "/v1/portal/redeem",
      headers: { origin: own, "x-academy-slot": "0" },
      payload: { ticket, verifier },
    });
    expect(redeemed.statusCode, redeemed.body).toBe(200);
    expect(redeemed.json().token).toBe("cs.0");
    const cookie = ([redeemed.headers["set-cookie"]].flat() as string[]).find((c) =>
      c.startsWith("__Host-academy_s0="),
    )!;
    expect(cookie.split(";")[0]!.slice("__Host-academy_s0=".length)).toBe(a.token);
    const me = await ctx.app.inject({
      method: "GET",
      url: "/v1/me/account",
      headers: { ...bearer("cs.0"), cookie: cookie.split(";")[0]!, origin: own },
    });
    expect(me.statusCode, me.body).toBe(200);
    expect(me.json().user.tenantId).toBe(a.user.tenantId);
  });
  it("rejects an incorrect verifier or origin and blocks handoff after removal", async () => {
    const a = await signup(ctx.app),
      d = await ready(a);
    const verifier = randomBytes(32).toString("base64url"),
      challenge = createHash("sha256").update(verifier).digest("base64url");
    const ticket = async () =>
      new URLSearchParams(
        new URL(
          (await call(a, "POST", "/v1/portal/handoff", { hostname: d.hostname, challenge })).json().url,
        ).hash.slice(1),
      ).get("ticket");
    expect(
      (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/portal/redeem",
          headers: { origin: "https://" + d.hostname },
          payload: { ticket: await ticket(), verifier: randomBytes(32).toString("base64url") },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/portal/redeem",
          headers: { origin: "https://evil.example.com" },
          payload: { ticket: await ticket(), verifier },
        })
      ).statusCode,
    ).toBe(403);
    const t = await ticket();
    await call(a, "DELETE", path + "/domain");
    expect(
      (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/portal/redeem",
          headers: { origin: "https://" + d.hostname },
          payload: { ticket: t, verifier },
        })
      ).statusCode,
    ).toBe(403);
  });
  it("renders only validated literal hosts into owned proxy config", () => {
    const h = "learning.customer.com";
    expect(nginxPortalConfig(h, true)).toContain("ssl_certificate /etc/letsencrypt/live/" + h + "/fullchain.pem");
    expect(nginxPortalConfig(h, false)).toContain("location /.well-known/acme-challenge/");
    expect(caddyPortalConfig(h)).toContain("header_up Host " + h);
    // The web app's local port (PORTAL_WEB_PORT): 3000 unless the portal runs beside another web app.
    expect(nginxPortalConfig(h, true)).toContain("proxy_pass http://127.0.0.1:3000;");
    // An nginx on an OpenSSL older than 3.5 refuses the hybrid: the classic groups alone there.
    expect(nginxPortalConfig(h, true, 3000, 4000, false)).toContain("ssl_ecdh_curve X25519:secp256r1:secp384r1;");
    expect(["3.5.1", "3.10.0", "4.0.0", "3.0.13"].map((v) => opensslHasHybrid(`OpenSSL ${v} 1 Jul 2025`))).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(nginxPortalConfig(h, true, 3001)).toContain("proxy_pass http://127.0.0.1:3001;");
    expect(caddyPortalConfig(h, 3001)).toContain("reverse_proxy 127.0.0.1:3001 {");
    // The API under /v1/ on the portal's own domain (ADR 0371), WebSockets included.
    expect(nginxPortalConfig(h, true)).toMatch(
      /location \/v1\/ \{ proxy_pass http:\/\/127\.0\.0\.1:4000; proxy_set_header Host learning\.customer\.com;[\s\S]*Upgrade \$http_upgrade/,
    );
    expect(nginxPortalConfig(h, true, 3000, 4100)).toContain("proxy_pass http://127.0.0.1:4100;");
    expect(caddyPortalConfig(h)).toContain(" handle /v1/* {\n  reverse_proxy 127.0.0.1:4000\n }");
    expect(() => nginxPortalConfig("x.com; include /etc/passwd", true)).toThrow();
  });
  it("checks real TLS trust, hostname and response on the pinned address without following redirects", async () => {
    const hostname = "portal-tls.example.com";
    const cert = await generate([{ name: "commonName", value: hostname }], {
      keySize: 2048,
      algorithm: "sha256",
      extensions: [{ name: "subjectAltName", altNames: [{ type: 2, value: hostname }] }],
    });
    let status = 200,
      proof = "expected";
    const server = createServer({ key: cert.private, cert: cert.cert }, (_req, res) => {
      res.writeHead(status, { "content-type": "application/json", location: "https://evil.example.com/" });
      res.end(JSON.stringify({ proof }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const tls = { port: (server.address() as { port: number }).port, ca: cert.cert };
    try {
      await expect(verifyPortalHttps(hostname, "expected", ["127.0.0.1"], tls)).resolves.toBeUndefined();
      await expect(verifyPortalHttps("wrong.example.com", "expected", ["127.0.0.1"], tls)).rejects.toThrow();
      await expect(verifyPortalHttps(hostname, "expected", ["127.0.0.1"], { ...tls, ca: "" })).rejects.toThrow();
      proof = "wrong";
      await expect(verifyPortalHttps(hostname, "expected", ["127.0.0.1"], tls)).rejects.toThrow();
      proof = "expected";
      status = 302;
      await expect(verifyPortalHttps(hostname, "expected", ["127.0.0.1"], tls)).rejects.toThrow();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
  it("waits for background certificate issuance and bounds a failed activation", async () => {
    const hostname = "portal-start.example.com";
    const cert = await generate([{ name: "commonName", value: hostname }], {
      keySize: 2048,
      algorithm: "sha256",
      extensions: [{ name: "subjectAltName", altNames: [{ type: 2, value: hostname }] }],
    });
    let served = 0;
    const server = createServer({}, (_req, res) => {
      served++;
      res.end(JSON.stringify({ proof: "issued" }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const tls = { port: (server.address() as { port: number }).port, ca: cert.cert };
    const issuing = setTimeout(() => server.setSecureContext({ key: cert.private, cert: cert.cert }), 100);
    try {
      await expect(
        waitForPortalHttps(() => verifyPortalHttps(hostname, "issued", ["127.0.0.1"], tls), 2000, 25),
      ).resolves.toBeUndefined();
      expect(served).toBe(1);
      await expect(
        waitForPortalHttps(() => verifyPortalHttps(hostname, "wrong", ["127.0.0.1"], tls), 50, 25),
      ).rejects.toThrow("wrong portal");
    } finally {
      clearTimeout(issuing);
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
  it("rejects expired handoffs and a membership suspended after the handoff started", async () => {
    const a = await signup(ctx.app),
      d = await ready(a);
    const verifier = randomBytes(32).toString("base64url"),
      challenge = createHash("sha256").update(verifier).digest("base64url");
    const ticket = async () =>
      new URLSearchParams(
        new URL(
          (await call(a, "POST", "/v1/portal/handoff", { hostname: d.hostname, challenge })).json().url,
        ).hash.slice(1),
      ).get("ticket")!;
    const redeem = (ticket: string) =>
      ctx.app.inject({
        method: "POST",
        url: "/v1/portal/redeem",
        headers: { origin: "https://" + d.hostname },
        payload: { ticket, verifier },
      });
    const expired = await ticket();
    await ctx.services.redis.del("portal-handoff:" + expired);
    expect((await redeem(expired)).statusCode).toBe(401);
    const pending = await ticket();
    await ctx.services.sql`update users set suspended_at=now() where id=${a.user.id}`;
    // The membership was suspended: its session ended, so the handoff is refused (ADR 0431).
    expect((await redeem(pending)).statusCode).toBe(401);
    expect((await call(a, "POST", "/v1/portal/handoff", { hostname: d.hostname, challenge })).statusCode).toBe(401);
  });

  it("hands off the organisation's own accounts only, never a platform account", async () => {
    const a = await signup(ctx.app),
      d = await ready(a);
    await publishOrganisation(ctx.app, a);
    const free = await catalogLearner(ctx, a.slug),
      member = await addUser(ctx.app, a, "student");
    const challenge = createHash("sha256").update(randomBytes(32).toString("base64url")).digest("base64url");
    const refused = await call(free, "POST", "/v1/portal/handoff", { hostname: d.hostname, challenge });
    expect(refused.statusCode, refused.body).toBe(403);
    expect(refused.json().error).toBe("platform_account");
    expect((await call(member, "POST", "/v1/portal/handoff", { hostname: d.hostname, challenge })).statusCode).toBe(
      200,
    );
  });
});
