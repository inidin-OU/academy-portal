import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import type { SsoConnectionView } from "@academy/contracts";
import { bearer, createTestApp, saveSettings, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
/** TXT records the fake DNS answers with, by name. */
const txt = new Map<string, string[]>();
beforeAll(async () => {
  ctx = await createTestApp();
  ctx.services.dns.resolveTxt = async (name) => {
    const values = txt.get(name);
    if (!values) throw Object.assign(new Error(`queryTxt ENOTFOUND ${name}`), { code: "ENOTFOUND" });
    return values.map((v) => [v]);
  };
});
afterAll(async () => {
  await ctx.close();
});

const inject = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
const domainName = () => `firma-${randomBytes(4).toString("hex")}.test`;

async function connect(token: string, extra: object = {}) {
  const res = await inject("POST", "/v1/admin/sso/connections", token, {
    provider: "microsoft",
    name: "Firmenkonto",
    directoryId: randomUUID(),
    clientId: "client-123",
    clientSecret: "a-very-secret-value-9876",
    secretExpiresAt: "2027-06-30",
    ...extra,
  });
  expect(res.statusCode).toBe(201);
  return res.json().connection as SsoConnectionView;
}

/** Adds a domain to a connection and publishes the TXT record the organisation was asked for. */
async function addDomain(token: string, connectionId: string, domain: string, publish = true) {
  const res = await inject("POST", `/v1/admin/sso/connections/${connectionId}/domains`, token, { domain });
  expect(res.statusCode).toBe(201);
  const record = (res.json().connection as SsoConnectionView).domains.find((d) => d.domain === domain)!.record;
  if (publish) txt.set(record.name, [record.value]);
  return record;
}

describe("company sign-in administration", () => {
  it("connects an app registration without ever showing the secret again", async () => {
    const org = await signup(ctx.app);
    const created = await connect(org.token);
    expect(created).toMatchObject({
      provider: "microsoft",
      clientId: "client-123",
      secretHint: "…9876",
      secretExpiresAt: "2027-06-30",
      active: false,
      testedAt: null,
      autoJoin: true,
      enforce: true,
      defaultRoles: ["student"],
    });
    expect(created.issuer).toBe(`https://login.microsoftonline.com/${created.directoryId}/v2.0`);
    const listed = await inject("GET", "/v1/admin/sso", org.token);
    expect(listed.json().setup.redirectUri).toMatch(/\/v1\/auth\/sso\/callback$/);
    expect(listed.body).not.toContain("a-very-secret-value");
    // The secret is sealed with the organisation's key.
    const [row] = await ctx.services.sql<
      { clientSecret: string }[]
    >`select client_secret from sso_connections where id = ${created.id}`;
    expect(row!.clientSecret).not.toContain("a-very-secret-value");

    // One Entra tenant belongs to one organisation.
    const other = await signup(ctx.app);
    const again = await inject("POST", "/v1/admin/sso/connections", other.token, {
      provider: "microsoft",
      name: "X",
      directoryId: created.directoryId,
      clientId: "c",
      clientSecret: "s",
    });
    expect(again.json().error).toBe("connection_exists");
    const google = await inject("POST", "/v1/admin/sso/connections", org.token, {
      provider: "google",
      name: "Workspace",
      clientId: "g",
      clientSecret: "gs",
    });
    expect(google.json().connection.issuer).toBe("https://accounts.google.com");
    const missing = await inject("POST", "/v1/admin/sso/connections", org.token, {
      provider: "oidc",
      name: "Okta",
      clientId: "o",
      clientSecret: "os",
    });
    expect(missing.statusCode).toBe(400);
  });

  it("proves domains by DNS, once across organisations", async () => {
    const org = await signup(ctx.app);
    const c = await connect(org.token);
    const domain = domainName();
    const record = await addDomain(org.token, c.id, domain, false);
    expect(record).toEqual({
      name: `_academy.${domain}`,
      value: expect.stringMatching(/^academy-verify=[0-9a-f]{32}$/),
    });
    const verify = (token: string, id: string) =>
      inject("POST", `/v1/admin/sso/connections/${id}/domains/${domain}/verify`, token);

    expect((await verify(org.token, c.id)).json().error).toBe("dns_record_missing");
    txt.set(record.name, ["something else", record.value]);
    const proven = (await verify(org.token, c.id)).json().connection as SsoConnectionView;
    expect(proven.domains[0]!.verifiedAt).not.toBeNull();
    expect(await ctx.services.domains.find(domain)).toMatchObject({ tenantId: org.user.tenantId, connectionId: c.id });

    // Another organisation can list the domain but not prove it while it is taken.
    const other = await signup(ctx.app);
    const theirs = await connect(other.token);
    const theirRecord = await addDomain(other.token, theirs.id, domain);
    expect((await verify(other.token, theirs.id)).json().error).toBe("domain_taken");
    // Once the first organisation removes its connection, the domain is free.
    expect((await inject("DELETE", `/v1/admin/sso/connections/${c.id}`, org.token)).statusCode).toBe(204);
    expect(await ctx.services.domains.find(domain)).toBeUndefined();
    txt.set(theirRecord.name, [theirRecord.value]);
    expect((await verify(other.token, theirs.id)).json().connection.domains[0].verifiedAt).not.toBeNull();
  });

  it("proves its domains again, with a new record, once it points at another directory", async () => {
    // A proven domain vouches for one directory's identities, not for the next one.
    const org = await signup(ctx.app);
    const c = await connect(org.token);
    const domain = domainName();
    const record = await addDomain(org.token, c.id, domain);
    const verify = () => inject("POST", `/v1/admin/sso/connections/${c.id}/domains/${domain}/verify`, org.token);
    expect((await verify()).json().connection.domains[0].verifiedAt).not.toBeNull();

    const renamed = await inject("PATCH", `/v1/admin/sso/connections/${c.id}`, org.token, { name: "Konzern" });
    expect(renamed.json().connection.domains[0].verifiedAt).not.toBeNull();

    const moved = (
      await inject("PATCH", `/v1/admin/sso/connections/${c.id}`, org.token, { directoryId: randomUUID() })
    ).json().connection as SsoConnectionView;
    expect(moved.domains[0]!.verifiedAt).toBeNull();
    expect(moved.domains[0]!.record.value).not.toBe(record.value);
    expect(await ctx.services.domains.find(domain)).toBeUndefined();
    // The record published for the old directory proves nothing now.
    expect((await verify()).json().error).toBe("dns_record_missing");
  });

  it("switches on only after a test and a proven domain, and off when the credentials change", async () => {
    const org = await signup(ctx.app);
    const c = await connect(org.token);
    const activate = () => inject("POST", `/v1/admin/sso/connections/${c.id}/activate`, org.token);
    expect((await activate()).json().error).toBe("not_tested");
    // (The test sign-in comes with the sign-in itself; here it is marked done directly.)
    await ctx.services.sql`update sso_connections set tested_at = now() where id = ${c.id}`;
    expect((await activate()).json().error).toBe("no_proven_domain");
    const domain = domainName();
    await addDomain(org.token, c.id, domain);
    await inject("POST", `/v1/admin/sso/connections/${c.id}/domains/${domain}/verify`, org.token);
    expect((await activate()).json().connection.active).toBe(true);

    // Settings keep it on; a new secret needs a new test.
    const settings = await inject("PATCH", `/v1/admin/sso/connections/${c.id}`, org.token, {
      autoJoin: false,
      enforce: false,
      defaultRoles: ["mentee", "student"],
    });
    expect(settings.json().connection).toMatchObject({
      active: true,
      autoJoin: false,
      enforce: false,
      defaultRoles: ["mentee", "student"],
    });
    const secret = await inject("PATCH", `/v1/admin/sso/connections/${c.id}`, org.token, {
      clientSecret: "another-secret-1234",
    });
    expect(secret.json().connection).toMatchObject({ active: false, testedAt: null, secretHint: "…1234" });

    // Removing the last proven domain switches it off too.
    await ctx.services.sql`update sso_connections set tested_at = now(), active = true where id = ${c.id}`;
    const removed = await inject("DELETE", `/v1/admin/sso/connections/${c.id}/domains/${domain}`, org.token);
    expect(removed.json().connection).toMatchObject({ active: false, domains: [] });
    expect(await ctx.services.domains.find(domain)).toBeUndefined();

    const audit = await ctx.services.sql<
      { action: string }[]
    >`select action from audit_log where tenant_id = ${org.user.tenantId} and action like 'sso.%' order by seq`;
    expect(audit.map((a) => a.action)).toEqual([
      "sso.connection_added",
      "sso.domain_added",
      "sso.domain_verified",
      "sso.connection_activated",
      "sso.connection_changed",
      "sso.connection_changed",
      "sso.domain_removed",
    ]);
  });

  it("follows the platform setting", async () => {
    const owner = await signup(ctx.app);
    try {
      // The admin console turns organisations' own sign-in off.
      await saveSettings(ctx.services.sql, { orgSignIn: false }, null);
      expect((await inject("GET", "/v1/admin/sso", owner.token)).json().setup.enabled).toBe(false);
      const blocked = await inject("POST", "/v1/admin/sso/connections", owner.token, {
        provider: "google",
        name: "W",
        clientId: "g",
        clientSecret: "s",
      });
      expect(blocked.json().error).toBe("org_sign_in_disabled");
    } finally {
      await saveSettings(ctx.services.sql, { orgSignIn: true }, null);
    }
  });
});
