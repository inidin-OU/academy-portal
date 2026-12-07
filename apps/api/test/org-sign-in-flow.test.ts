import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { SignJWT, exportJWK, generateKeyPair, type JWK } from "jose";
import type { SsoConnectionView } from "@academy/contracts";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { companyIdentity } from "../src/auth/sso.js";
import { hashPassword } from "../src/auth/passwords.js";
import { remindExpiringSecrets } from "../src/modules/sso/reminders.js";
import type { MemoryMailer } from "../src/mail/mailer.js";

// ── A fake OpenID Connect provider: one issuer per path prefix (/<directory>) ──
interface Grant {
  issuer: string;
  claims: Record<string, unknown>;
  challenge: string;
  clientId: string;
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
      if (path === "/.well-known/openid-configuration") {
        return json(200, {
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          jwks_uri: `${issuer}/jwks`,
        });
      }
      if (path === "/jwks") return json(200, { keys: [jwk] });
      if (path === "/token") {
        const form = new URLSearchParams(body);
        const grant = grants.get(form.get("code")!);
        grants.delete(form.get("code")!);
        const pkce = createHash("sha256")
          .update(form.get("code_verifier") ?? "")
          .digest("base64url");
        if (!grant || form.get("client_secret") !== "s3cret-value-1234" || pkce !== grant.challenge)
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
  ctx = await createTestApp({ webUrl: "https://web.example", ssoAllowHttp: true });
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

const inject = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, token?: string, payload?: object) =>
  ctx.app.inject({ method, url, ...(token ? { headers: bearer(token) } : {}), ...(payload ? { payload } : {}) });
const fragment = (location: string) => new URLSearchParams(location.split("#")[1] ?? "");
const claimsOf = (token: string) =>
  JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString()) as Record<string, unknown>;

/** Follows a redirect to the fake provider, which answers as `claims` (with the request's nonce unless overridden). */
async function throughProvider(
  authorizeUrl: string,
  claims: Record<string, unknown>,
  opts: { clientId?: string } = {},
) {
  const url = new URL(authorizeUrl);
  const code = randomBytes(8).toString("hex");
  grants.set(code, {
    issuer: url.origin + url.pathname.replace(/\/authorize$/, ""),
    // A company provider vouches for its addresses unless a test says otherwise.
    claims: { nonce: url.searchParams.get("nonce"), email_verified: true, ...claims },
    challenge: url.searchParams.get("code_challenge")!,
    clientId: opts.clientId ?? url.searchParams.get("client_id")!,
  });
  const res = await inject(
    "GET",
    `/v1/auth/sso/callback?${new URLSearchParams({ code, state: url.searchParams.get("state")! })}`,
  );
  expect(res.statusCode).toBe(302);
  return res.headers.location as string;
}

/** An organisation with a tested, switched-on company sign-in for one proven domain. */
async function companyWithSignIn(settings: object = {}) {
  const org = await signup(ctx.app);
  const domain = `staff-${randomBytes(4).toString("hex")}.test`;
  const created = await inject("POST", "/v1/admin/sso/connections", org.token, {
    provider: "oidc",
    name: "Company login",
    issuer: `${base}/${randomBytes(4).toString("hex")}`,
    clientId: "academy-app",
    clientSecret: "s3cret-value-1234",
    ...settings,
  });
  const c = created.json().connection as SsoConnectionView;
  const record = (await inject("POST", `/v1/admin/sso/connections/${c.id}/domains`, org.token, { domain })).json()
    .connection.domains[0].record;
  txt.set(record.name, [record.value]);
  await inject("POST", `/v1/admin/sso/connections/${c.id}/domains/${domain}/verify`, org.token);

  // The administrator tests it once with their own company account.
  const { url } = (await inject("POST", `/v1/admin/sso/connections/${c.id}/test`, org.token)).json();
  const back = await throughProvider(url, { sub: "admin-1", email: `it@${domain}`, name: "IT" });
  expect(back).toBe(`https://web.example/admin/sign-in?sso_test=${c.id}`);
  expect((await inject("GET", `/v1/admin/sso/connections/${c.id}/test`, org.token)).json().result).toMatchObject({
    ok: true,
    email: `it@${domain}`,
    domainProven: true,
  });
  expect((await inject("POST", `/v1/admin/sso/connections/${c.id}/activate`, org.token)).json().connection.active).toBe(
    true,
  );
  return { org, connection: c, domain };
}

async function signInAs(connectionId: string, claims: Record<string, unknown>) {
  const start = await inject("GET", `/v1/auth/sso/${connectionId}/start`);
  expect(start.statusCode).toBe(302);
  return fragment(await throughProvider(start.headers.location as string, claims));
}

describe("company sign-in", () => {
  it("finds the organisation by email domain; staff join on their first sign-in", async () => {
    const { org, connection, domain } = await companyWithSignIn({ defaultRoles: ["mentee", "student"] });
    const email = `ana@${domain}`;
    const found = await inject("GET", `/v1/auth/sso/discover?${new URLSearchParams({ email })}`);
    expect(found.json().startUrl).toContain(`/v1/auth/sso/${connection.id}/start?login_hint=`);
    const start = await inject("GET", new URL(found.json().startUrl).pathname + new URL(found.json().startUrl).search);
    expect(new URL(start.headers.location as string).searchParams.get("login_hint")).toBe(email);
    expect((await inject("GET", "/v1/auth/sso/discover?email=someone%40elsewhere.test")).json().error).toBe(
      "no_company_sign_in",
    );

    const back = fragment(
      await throughProvider(start.headers.location as string, { sub: "u-ana", email, name: "Ana Example" }),
    );
    const claims = claimsOf(back.get("token")!);
    expect(claims).toMatchObject({
      tid: org.user.tenantId,
      roles: ["mentee", "student"],
      sso: org.user.tenantId,
      email,
    });
    // The company vouches for the address; the account needs no further proof.
    const [account] = await ctx.services.sql<
      { emailVerifiedAt: Date | null }[]
    >`select email_verified_at from accounts where email = ${email}`;
    expect(account!.emailVerifiedAt).not.toBeNull();
    const people = (await inject("GET", "/v1/users", org.token)).json().users as { email: string; roles: string[] }[];
    expect(people.find((p) => p.email === email)?.roles).toEqual(["mentee", "student"]);

    // Next time the company identity finds the same person, whatever address the company now sends.
    const again = claimsOf(
      (await signInAs(connection.id, { sub: "u-ana", email: `ana.example@${domain}`, name: "Ana" })).get("token")!,
    );
    expect(again.sub).toBe(claims.sub);

    // The organisation's own sign-in link lists it.
    expect((await inject("GET", `/v1/public/orgs/${org.slug}/sign-in`)).json().options).toEqual([
      {
        id: connection.id,
        provider: "oidc",
        name: "Company login",
        startUrl: expect.stringContaining(`/v1/auth/sso/${connection.id}/start`),
      },
    ]);
  });

  it("uses the organisation's own account, never a platform account with the address (ADR 0023)", async () => {
    const { connection, domain } = await companyWithSignIn();
    const email = `ben@${domain}`;
    // Someone registered this address on the platform: that account stays as it is.
    const [platform] = await ctx.services.sql<{ id: string }[]>`select link_account(${email}, 'Ben', null) as id`;
    await ctx.services
      .sql`update accounts set password_hash = ${await hashPassword("Platform pass 1!")} where id = ${platform!.id}`;
    const back = await signInAs(connection.id, { sub: "u-ben", email, name: "Ben" });
    const claims = claimsOf(back.get("token")!);
    expect(claims.acc).not.toBe(platform!.id);
    const accounts = await ctx.services.sql<
      { id: string; tenantId: string | null; passwordHash: string | null }[]
    >`select id, tenant_id, password_hash from accounts where email = ${email}`;
    expect(accounts.find((a) => a.id === platform!.id)!.passwordHash).not.toBeNull();
    expect(accounts.find((a) => a.id === claims.acc)!.tenantId).not.toBeNull();
  });

  it("takes over the organisation's account with the address and drops what someone else set up", async () => {
    const { org, connection, domain } = await companyWithSignIn();
    const email = `bea@${domain}`;
    await inject("POST", "/v1/users", org.token, { email, name: "Bea", roles: ["student"] });
    // Someone set a password on the invited account without ever proving the mailbox.
    await ctx.services
      .sql`update accounts set password_hash = ${await hashPassword("Squatter pass 1!")} where email = ${email}`;
    const claims = claimsOf((await signInAs(connection.id, { sub: "u-bea", email, name: "Bea" })).get("token")!);
    const [account] = await ctx.services.sql<
      { id: string; passwordHash: string | null }[]
    >`select id, password_hash from accounts where email = ${email}`;
    expect(claims.acc).toBe(account!.id);
    expect(account!.passwordHash).toBeNull();
  });

  it("connects an existing account only with an address the provider vouches for", async () => {
    const { org, connection, domain } = await companyWithSignIn();
    // Someone registers the global administrator's address at a provider that doesn't check mailboxes.
    const boss = `boss-${randomBytes(3).toString("hex")}@${domain}`;
    await ctx.services
      .sql`update accounts set email = ${boss} where id = (select account_id from users where id = ${org.user.id})`;
    await ctx.services.sql`update users set email = ${boss} where id = ${org.user.id}`;
    for (const verified of [false, undefined]) {
      const claims = {
        sub: `u-${randomBytes(3).toString("hex")}`,
        email: boss,
        name: "Not the boss",
        email_verified: verified,
      };
      expect((await signInAs(connection.id, claims)).get("error")).toBe("sso_email_unverified");
    }
    const [linked] = await ctx.services
      .sql`select 1 from user_identities i join users u on u.account_id = i.account_id where u.id = ${org.user.id} and i.provider = 'sso'`;
    expect(linked).toBeUndefined();
    // A new person needs no account of anyone else: the sign-in goes on.
    expect(
      (await signInAs(connection.id, { sub: "u-new", email: `new@${domain}`, email_verified: undefined })).get("token"),
    ).toBeTruthy();
    // Connecting is on the organisation's record.
    const rows = await ctx.services.sql<{ details: { existingAccount: boolean } }[]>`
      select details from audit_log where tenant_id = ${org.user.tenantId} and action = 'account.identity_connected'`;
    expect(rows.length).toBeGreaterThan(0);
  });

  it("refuses addresses outside the proven domains and tokens that aren't for us", async () => {
    const { connection, domain } = await companyWithSignIn();
    expect((await signInAs(connection.id, { sub: "u-x", email: "x@unproven.test" })).get("error")).toBe(
      "sso_domain_not_allowed",
    );
    const start = await inject("GET", `/v1/auth/sso/${connection.id}/start`);
    expect(
      fragment(
        await throughProvider(
          start.headers.location as string,
          { sub: "u-y", email: `y@${domain}` },
          { clientId: "someone-else" },
        ),
      ).get("error"),
    ).toBe("sso_failed");
    expect((await signInAs(connection.id, { sub: "u-z", email: `z@${domain}`, nonce: "replayed" })).get("error")).toBe(
      "sso_failed",
    );
    // A replayed answer finds no state.
    const replay = await inject("GET", "/v1/auth/sso/callback?code=c&state=unknown");
    expect(fragment(replay.headers.location as string).get("error")).toBe("sso_expired");
  });

  it("lets only invited people in when staff don't join on their own", async () => {
    const { org, connection, domain } = await companyWithSignIn({ autoJoin: false });
    expect((await signInAs(connection.id, { sub: "u-c", email: `cleo@${domain}` })).get("error")).toBe(
      "sso_not_invited",
    );
    await inject("POST", "/v1/users", org.token, { email: `dan@${domain}`, name: "Dan", roles: ["trainer"] });
    const back = await signInAs(connection.id, { sub: "u-d", email: `dan@${domain}` });
    expect(claimsOf(back.get("token")!)).toMatchObject({ tid: org.user.tenantId, roles: ["trainer"] });
  });

  it("stops when the connection is switched off", async () => {
    const { org, connection, domain } = await companyWithSignIn();
    await inject("POST", `/v1/admin/sso/connections/${connection.id}/deactivate`, org.token);
    const start = await inject("GET", `/v1/auth/sso/${connection.id}/start`);
    expect(fragment(start.headers.location as string).get("error")).toBe("sso_unavailable");
    expect(
      (await inject("GET", `/v1/auth/sso/discover?${new URLSearchParams({ email: `e@${domain}` })}`)).json().error,
    ).toBe("no_company_sign_in");
    expect((await inject("GET", `/v1/public/orgs/${org.slug}/sign-in`)).json().options).toEqual([]);
  });
});

describe("company sign-in only", () => {
  const PASSWORD = "Company pass word 9!";

  it("lets staff, administrators too, into the organisation only through the company sign-in (ADR 0432)", async () => {
    const { org, connection, domain } = await companyWithSignIn();
    const email = `fay@${domain}`;
    await signInAs(connection.id, { sub: "u-fay", email });
    await ctx.services.sql`update accounts set password_hash = ${await hashPassword(PASSWORD)} where email = ${email}`;
    // A password sign-in doesn't enter the organisation, and its own account has no session elsewhere.
    expect((await inject("POST", "/v1/auth/login", undefined, { email, password: PASSWORD })).json().error).toBe(
      "company_sign_in",
    );
    expect(
      (await inject("POST", "/v1/auth/login", undefined, { email, password: PASSWORD, tenantSlug: org.slug })).json()
        .error,
    ).toBe("company_sign_in");

    // An administrator with an address in the domain doesn't either: when the company removes them,
    // their password must not keep them in. They sign in with their company account.
    await inject("POST", "/v1/users", org.token, { email: `boss@${domain}`, name: "Boss", roles: ["org_admin"] });
    await ctx.services
      .sql`update accounts set password_hash = ${await hashPassword(PASSWORD)}, email_verified_at = now() where email = ${`boss@${domain}`}`;
    expect(
      (
        await inject("POST", "/v1/auth/login", undefined, {
          email: `boss@${domain}`,
          password: PASSWORD,
          tenantSlug: org.slug,
        })
      ).json().error,
    ).toBe("company_sign_in");
    const boss = claimsOf(
      (await signInAs(connection.id, { sub: "u-boss", email: `boss@${domain}`, name: "Boss" })).get("token")!,
    );
    expect(boss).toMatchObject({ tid: org.user.tenantId, roles: ["org_admin"], sso: org.user.tenantId });
  });

  it("switches company sign-in only on only while an administrator keeps a way in (ADR 0432)", async () => {
    const { org, connection, domain } = await companyWithSignIn({ enforce: false });
    // The only administrator now has an address in the domain and no company identity yet.
    const own = `owner@${domain}`;
    await ctx.services
      .sql`update accounts set email = ${own} where id = (select account_id from users where id = ${org.user.id})`;
    await ctx.services.sql`update users set email = ${own} where id = ${org.user.id}`;
    // A session with the new address (the old one ended with the address).
    const password = "Owner pass word 9!";
    await ctx.services
      .sql`update accounts set password_hash = ${await hashPassword(password)}, email_verified_at = now() where email = ${own}`;
    const signedIn = (
      await inject("POST", "/v1/auth/login", undefined, { email: own, password, tenantSlug: org.slug })
    ).json().token as string;
    const on = (token: string) =>
      inject("PATCH", `/v1/admin/sso/connections/${connection.id}`, token, { enforce: true });
    const refused = await on(signedIn);
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toBe("no_administrator_left");
    // Once their company account is connected, it switches on.
    const viaCompany = (await signInAs(connection.id, { sub: "u-owner", email: own, name: "Owner" })).get("token")!;
    expect((await on(viaCompany)).json().connection.enforce).toBe(true);
  });

  it("signs staff out when it is switched on, and stays out of the way when it is off", async () => {
    const { org, connection, domain } = await companyWithSignIn({ enforce: false });
    const email = `gus@${domain}`;
    const session = (await signInAs(connection.id, { sub: "u-gus", email })).get("token")!;
    await ctx.services.sql`update accounts set password_hash = ${await hashPassword(PASSWORD)} where email = ${email}`;
    expect(
      (await inject("POST", "/v1/auth/login", undefined, { email, password: PASSWORD })).json().user.tenantId,
    ).toBe(org.user.tenantId);

    expect(
      (await inject("PATCH", `/v1/admin/sso/connections/${connection.id}`, org.token, { enforce: true })).json()
        .connection.enforce,
    ).toBe(true);
    expect((await inject("GET", "/v1/me", session)).statusCode).toBe(401);
    expect((await inject("POST", "/v1/auth/login", undefined, { email, password: PASSWORD })).json().error).toBe(
      "company_sign_in",
    );
    // The administrator who set it up is not affected.
    expect((await inject("GET", "/v1/admin/sso", org.token)).statusCode).toBe(200);
  });
});

describe("expiring client secrets", () => {
  it("reminds the organisation's administrators once", async () => {
    const { org, connection } = await companyWithSignIn();
    await // fixed clock: ten days ahead: far from any boundary
    ctx.services.sql`update sso_connections set secret_expires_at = current_date + 10 where id = ${connection.id}`;
    const mailer = ctx.services.mailer as MemoryMailer;
    const owner = `owner@${org.slug}.test`;
    await remindExpiringSecrets(ctx.services.sql, mailer, "https://web.example");
    const mail = mailer.last(owner)!;
    expect(mail.subject).toContain("client secret expires");
    expect(mail.text).toContain("https://web.example/admin/sign-in");
    const sent = mailer.sent.filter((m) => m.to === owner).length;
    await remindExpiringSecrets(ctx.services.sql, mailer, "https://web.example");
    expect(mailer.sent.filter((m) => m.to === owner).length).toBe(sent);
    // A new secret starts over.
    await inject("PATCH", `/v1/admin/sso/connections/${connection.id}`, org.token, {
      clientSecret: "s3cret-value-5678",
      // fixed clock: five days ahead: far from any boundary
      secretExpiresAt: new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10),
    });
    await remindExpiringSecrets(ctx.services.sql, mailer, "https://web.example");
    expect(mailer.sent.filter((m) => m.to === owner).length).toBe(sent + 1);
  });
});

describe("company identities", () => {
  const tid = "11111111-2222-3333-4444-555555555555";
  it("Microsoft: the connected tenant, the object id, and the sign-in name when there is no email claim", () => {
    expect(
      companyIdentity(
        "microsoft",
        { tid, oid: "o-1", sub: "pairwise", preferred_username: "Ana@Firma.de", name: "Ana" },
        tid,
      ),
    ).toEqual({ subject: "o-1", email: "ana@firma.de", name: "Ana", verified: true });
    expect(() => companyIdentity("microsoft", { tid: "other", oid: "o-1", email: "a@firma.de" }, tid)).toThrow(
      "sso_wrong_directory",
    );
  });
  it("Google: Workspace accounts with a verified address only", () => {
    expect(
      companyIdentity("google", { sub: "g-1", email: "a@firma.de", email_verified: true, hd: "Firma.de" }, null),
    ).toMatchObject({ subject: "g-1", workspace: "firma.de" });
    expect(() => companyIdentity("google", { sub: "g-1", email: "a@gmail.com", email_verified: true }, null)).toThrow(
      "sso_wrong_directory",
    );
    expect(() =>
      companyIdentity("google", { sub: "g-1", email: "a@firma.de", email_verified: false, hd: "firma.de" }, null),
    ).toThrow("sso_wrong_directory");
  });
});
