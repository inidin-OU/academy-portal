import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { SignJWT, exportJWK, generateKeyPair, type JWK } from "jose";
import type { SsoConnectionView } from "@academy/contracts";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * Company sign-in across a move to new host names (ADR 0501): a connection made before the move keeps
 * sending its old redirect URI, the one the provider knows, until a test with the new one works; the
 * administrator sees both. The fake provider insists that the code exchange names the redirect URI
 * the sign-in started with, as real ones do.
 */
interface Grant {
  issuer: string;
  claims: Record<string, unknown>;
  challenge: string;
  clientId: string;
  redirectUri: string;
}
const grants = new Map<string, Grant>();
let base = "";
let jwk: JWK;
let sign: (claims: Record<string, unknown>, issuer: string, audience: string) => Promise<string>;
const provider: Server = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    void (async () => {
      const url = new URL(req.url!, "http://x");
      const json = (status: number, v: unknown) =>
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(v));
      const [, dir, ...rest] = url.pathname.split("/");
      const issuer = `${base}/${dir}`;
      const path = `/${rest.join("/")}`;
      if (path === "/.well-known/openid-configuration")
        return json(200, {
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          jwks_uri: `${issuer}/jwks`,
        });
      if (path === "/jwks") return json(200, { keys: [jwk] });
      if (path === "/token") {
        const form = new URLSearchParams(body);
        const grant = grants.get(form.get("code")!);
        grants.delete(form.get("code")!);
        const pkce = createHash("sha256")
          .update(form.get("code_verifier") ?? "")
          .digest("base64url");
        if (!grant || pkce !== grant.challenge || form.get("redirect_uri") !== grant.redirectUri)
          return json(400, { error: "invalid_grant" });
        return json(200, {
          access_token: "x",
          token_type: "Bearer",
          id_token: await sign(grant.claims, grant.issuer, grant.clientId),
        });
      }
      json(404, {});
    })();
  });
});

const OLD_API = "https://api.old.example.org";
let ctx: TestContext;
const txt = new Map<string, string[]>();
beforeAll(async () => {
  await new Promise<void>((r) => provider.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
  const keys = await generateKeyPair("RS256");
  jwk = { ...(await exportJWK(keys.publicKey)), kid: "k1", alg: "RS256" };
  sign = (claims, issuer, audience) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(keys.privateKey);
  // The move is tomorrow, so the connections made here count as made before it.
  const movedAt = new Date(Date.now() + 86400_000);
  ctx = await createTestApp({
    webUrl: "https://web.example",
    ssoAllowHttp: true,
    hostMove: { legacyApiUrl: OLD_API, movedAt, transitionEnds: new Date(movedAt.getTime() + 90 * 86400_000) },
  });
  ctx.services.dns.resolveTxt = async (name) => {
    const v = txt.get(name);
    if (!v) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
    return v.map((x) => [x]);
  };
});
afterAll(async () => {
  await ctx.close();
  provider.closeAllConnections();
  await new Promise((r) => provider.close(r));
});

const inject = (method: "GET" | "POST", url: string, token?: string, payload?: object) =>
  ctx.app.inject({ method, url, ...(token ? { headers: bearer(token) } : {}), ...(payload ? { payload } : {}) });
const newCallback = () => `${ctx.config.cell.apiUrl}/v1/auth/sso/callback`;

/** The provider answers for the redirect URI in `authorizeUrl`; the callback arrives (through the old host or not). */
async function throughProvider(authorizeUrl: string, claims: Record<string, unknown>) {
  const url = new URL(authorizeUrl);
  const code = randomBytes(8).toString("hex");
  grants.set(code, {
    issuer: url.origin + url.pathname.replace(/\/authorize$/, ""),
    claims: { nonce: url.searchParams.get("nonce"), email_verified: true, ...claims },
    challenge: url.searchParams.get("code_challenge")!,
    clientId: url.searchParams.get("client_id")!,
    redirectUri: url.searchParams.get("redirect_uri")!,
  });
  const res = await inject(
    "GET",
    `/v1/auth/sso/callback?${new URLSearchParams({ code, state: url.searchParams.get("state")! })}`,
  );
  expect(res.statusCode).toBe(302);
  return res.headers.location as string;
}

async function connection() {
  const org = await signup(ctx.app);
  const domain = `staff-${randomBytes(4).toString("hex")}.test`;
  const created = await inject("POST", "/v1/admin/sso/connections", org.token, {
    provider: "oidc",
    name: "Company login",
    issuer: `${base}/${randomBytes(4).toString("hex")}`,
    clientId: "academy-app",
    clientSecret: "s3cret-value-1234",
  });
  const c = created.json().connection as SsoConnectionView;
  const record = (await inject("POST", `/v1/admin/sso/connections/${c.id}/domains`, org.token, { domain })).json()
    .connection.domains[0].record;
  txt.set(record.name, [record.value]);
  await inject("POST", `/v1/admin/sso/connections/${c.id}/domains/${domain}/verify`, org.token);
  return { org, c, domain };
}
const view = async (token: string, id: string) =>
  ((await inject("GET", "/v1/admin/sso", token)).json().connections as SsoConnectionView[]).find((x) => x.id === id)!;

describe("company sign-in across a move", () => {
  it("keeps the old redirect URI until a test with the new one works, then uses the new one", async () => {
    const { org, c, domain } = await connection();
    const setup = (await inject("GET", "/v1/admin/sso", org.token)).json().setup;
    expect(setup.redirectUri).toBe(newCallback());
    expect((await view(org.token, c.id)).move).toEqual({
      until: ctx.config.hostMove!.transitionEnds.toISOString(),
      redirectUri: { current: `${OLD_API}/v1/auth/sso/callback`, next: newCallback() },
    });

    // An ordinary test sends the old one; the code exchange names it again.
    const first = (await inject("POST", `/v1/admin/sso/connections/${c.id}/test`, org.token)).json().url;
    expect(new URL(first).searchParams.get("redirect_uri")).toBe(`${OLD_API}/v1/auth/sso/callback`);
    expect(await throughProvider(first, { sub: "it-1", email: `it@${domain}` })).toBe(
      `https://web.example/admin/sign-in?sso_test=${c.id}`,
    );
    expect((await inject("GET", `/v1/admin/sso/connections/${c.id}/test`, org.token)).json().result.ok).toBe(true);
    expect((await view(org.token, c.id)).move).not.toBeNull();

    // People sign in with the old one meanwhile.
    await inject("POST", `/v1/admin/sso/connections/${c.id}/activate`, org.token);
    const start = await inject("GET", `/v1/auth/sso/${c.id}/start`);
    expect(new URL(start.headers.location as string).searchParams.get("redirect_uri")).toBe(
      `${OLD_API}/v1/auth/sso/callback`,
    );
    const signedIn = await throughProvider(start.headers.location as string, { sub: "ana", email: `ana@${domain}` });
    expect(signedIn).toMatch(/^https:\/\/web\.example\/auth\/callback#token=/);

    // A test with the new one that the provider refuses changes nothing.
    const refused = (
      await inject("POST", `/v1/admin/sso/connections/${c.id}/test`, org.token, { address: "new" })
    ).json().url;
    expect(new URL(refused).searchParams.get("redirect_uri")).toBe(newCallback());
    const cancelled = await inject(
      "GET",
      `/v1/auth/sso/callback?${new URLSearchParams({ error: "access_denied", state: new URL(refused).searchParams.get("state")! })}`,
    );
    expect(cancelled.statusCode).toBe(302);
    expect((await view(org.token, c.id)).move).not.toBeNull();

    // The test with the new one works: the connection switches for good.
    const next = (await inject("POST", `/v1/admin/sso/connections/${c.id}/test`, org.token, { address: "new" })).json()
      .url;
    await throughProvider(next, { sub: "it-1", email: `it@${domain}` });
    expect((await view(org.token, c.id)).move).toBeNull();
    const [row] = await ctx.services.sql<{ addressConfirmedAt: Date | null }[]>`
      select address_confirmed_at from sso_connections where id = ${c.id}`;
    expect(row!.addressConfirmedAt).toBeInstanceOf(Date);
    const [entry] = await ctx.services.sql<{ details: { address?: string } }[]>`
      select details from audit_log where target = ${`sso:${c.id}`} and action = 'sso.connection_tested' order by seq desc limit 1`;
    expect(entry!.details.address).toBe("new");
    const after = await inject("GET", `/v1/auth/sso/${c.id}/start`);
    expect(new URL(after.headers.location as string).searchParams.get("redirect_uri")).toBe(newCallback());
  });

  it("asks nothing of a connection whose test isn't about the move", async () => {
    const { org, c } = await connection();
    await ctx.services.sql`update sso_connections set address_confirmed_at = now() where id = ${c.id}`;
    expect((await view(org.token, c.id)).move).toBeNull();
    const url = (await inject("POST", `/v1/admin/sso/connections/${c.id}/test`, org.token, { address: "new" })).json()
      .url;
    expect(new URL(url).searchParams.get("redirect_uri")).toBe(newCallback());
    expect(
      (await inject("POST", `/v1/admin/sso/connections/${c.id}/test`, org.token, { address: "old" })).statusCode,
    ).toBe(400);
  });
});
