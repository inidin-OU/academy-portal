/**
 * Pinning tests for the connection routes of modules/sso/routes.ts with OpenID Connect providers: create and
 * change refused as connection_exists (rolled back, nothing released), SAML fields on another provider, domains to
 * prove again after a new directory, activation's refusals in their order, deactivation and removal.
 */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { SsoConnectionView } from "@academy/contracts";
import { CONNECTION_EXISTS, NOT_FOUND, domainName, outcome, refused, ssoPinKit } from "./sso-admin-pin-kit.js";

const k = ssoPinKit();
const base = "/v1/admin/sso/connections";
const entry = (action: string, id: string, actorId: string, details: Record<string, unknown> = {}) => ({
  action,
  target: `sso:${id}`,
  actorId,
  details,
});

describe("connection_exists", () => {
  it("refuses creating a connection to a directory another organisation connected, writing nothing", async () => {
    const first = await k.owner();
    const directoryId = randomUUID();
    await k.connect(first.token, { directoryId });
    const second = await k.owner();
    const res = await k.call("POST", base, second.token, {
      provider: "microsoft",
      name: "Copy",
      directoryId,
      clientId: "c",
      clientSecret: "s",
    });
    expect(outcome(res)).toEqual(refused(409, "connection_exists", CONNECTION_EXISTS));
    expect(await k.audits(second.user.tenantId)).toEqual([]);
    const [held] = await k.ctx().services.sql<{ n: number }[]>`
      select count(*)::int as n from sso_connections where tenant_id = ${second.user.tenantId}`;
    expect(held!.n).toBe(0);
  });

  it("refuses pointing a connection at such a directory, rolls the domains back and releases none", async () => {
    const first = await k.owner();
    const taken = randomUUID();
    await k.connect(first.token, { directoryId: taken });
    const second = await k.owner();
    const c = await k.connect(second.token, { enforce: false });
    const domain = domainName();
    await k.prove(second.token, c.id, domain);
    const before = {
      switches: await k.switches(c.id),
      domains: await k.domainRows(c.id),
      audits: await k.audits(second.user.tenantId),
    };
    const res = await k.call("PATCH", `${base}/${c.id}`, second.token, { directoryId: taken });
    expect(outcome(res)).toEqual(refused(409, "connection_exists", CONNECTION_EXISTS));
    expect({
      switches: await k.switches(c.id),
      domains: await k.domainRows(c.id),
      audits: await k.audits(second.user.tenantId),
    }).toEqual(before);
    expect(before.domains.map((d) => d.verified)).toEqual([true]);
    expect(await k.claim(domain)).toEqual({ tenantId: second.user.tenantId, connectionId: c.id, cellId: k.cell() });
  });
});

describe("changing a connection", () => {
  it("refuses SAML fields on another provider with saml_settings_invalid", async () => {
    const owner = await k.owner();
    const c = await k.connect(owner.token);
    const before = await k.audits(owner.user.tenantId);
    const notSaml = refused(400, "saml_settings_invalid", "this is not a SAML connection");
    for (const body of [
      { samlMetadata: "<EntityDescriptor/>" },
      { samlEmailAttribute: "mail" },
      { samlNameAttribute: "cn" },
      { rotateSamlKey: true },
      { name: "Renamed", samlEmailAttribute: "mail" },
    ])
      expect(outcome(await k.call("PATCH", `${base}/${c.id}`, owner.token, body)), JSON.stringify(body)).toEqual(
        notSaml,
      );
    const listed = (await k.call("GET", "/v1/admin/sso", owner.token)).json().connections as SsoConnectionView[];
    expect(listed.map((x) => x.name)).toEqual(["Firmenkonto"]);
    expect(await k.audits(owner.user.tenantId)).toEqual(before);
    // A connection that is not there is not found first.
    const missing = await k.call("PATCH", `${base}/${randomUUID()}`, owner.token, { samlEmailAttribute: "mail" });
    expect(outcome(missing)).toEqual(refused(404, "not_found", NOT_FOUND));
  });

  it("names the proven domains a new directory has to prove again, with new tokens, and releases them", async () => {
    const owner = await k.owner();
    const c = await k.connect(owner.token, { enforce: false });
    const [proven, pending] = [domainName("aa"), domainName("bb")];
    await k.prove(owner.token, c.id, proven);
    await k.addDomain(owner.token, c.id, pending);
    await k.switchOn(owner.token, c.id);
    const before = await k.domainRows(c.id);

    const res = await k.call("PATCH", `${base}/${c.id}`, owner.token, { directoryId: randomUUID() });
    expect({ status: res.statusCode, cache: res.headers["cache-control"] }).toEqual({ status: 200, cache: "no-store" });
    const view = res.json().connection as SsoConnectionView;
    expect({ active: view.active, testedAt: view.testedAt }).toEqual({ active: false, testedAt: null });
    expect(view.domains.map((d) => [d.domain, d.verifiedAt])).toEqual([
      [proven, null],
      [pending, null],
    ]);
    const after = await k.domainRows(c.id);
    expect(after.map((d) => d.verified)).toEqual([false, false]);
    expect(after[0]!.token).not.toBe(before[0]!.token);
    expect(after[1]!.token).toBe(before[1]!.token);
    expect(await k.claim(proven)).toBeUndefined();
    expect((await k.audits(owner.user.tenantId)).at(-1)).toEqual(
      entry("sso.connection_changed", c.id, owner.user.id, {
        fields: ["directoryId"],
        retest: true,
        domainsToProveAgain: [proven],
      }),
    );
  });

  it("records a new secret as `secret`, needs a new test and keeps the domains of the same directory", async () => {
    const owner = await k.owner();
    const c = await k.connect(owner.token, { enforce: false });
    const domain = domainName();
    await k.prove(owner.token, c.id, domain);
    await k.switchOn(owner.token, c.id);
    const res = await k.call("PATCH", `${base}/${c.id}`, owner.token, {
      name: "Konzern",
      clientSecret: "another-secret-5678",
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().connection).toMatchObject({
      name: "Konzern",
      secretHint: "…5678",
      active: false,
      testedAt: null,
    });
    expect((await k.domainRows(c.id)).map((d) => d.verified)).toEqual([true]);
    expect(await k.claim(domain)).toEqual({ tenantId: owner.user.tenantId, connectionId: c.id, cellId: k.cell() });
    expect((await k.audits(owner.user.tenantId)).at(-1)).toEqual(
      entry("sso.connection_changed", c.id, owner.user.id, { fields: ["name", "secret"], retest: true }),
    );
  });
});

describe("a secret's expiry", () => {
  it("clears the reminder with a new secret or expiry date, and keeps both columns on other changes", async () => {
    const owner = await k.owner();
    const c = await k.connect(owner.token, { enforce: false, secretExpiresAt: "2027-06-30" });
    const db = k.ctx().services.sql;
    // A reminder sent at a fixed moment; the column has no default and no check.
    const remind = () =>
      db`update sso_connections set expiry_reminded_at = '2026-01-15T09:00:00Z'::timestamptz where id = ${c.id}`;
    const read = async () => {
      const [row] = await db<{ expires: string | null; reminded: string | null }[]>`
        select secret_expires_at::text as expires,
          to_char(expiry_reminded_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as reminded
        from sso_connections where id = ${c.id}`;
      return row!;
    };
    const patch = async (body: object) => {
      const res = await k.call("PATCH", `${base}/${c.id}`, owner.token, body);
      expect(res.statusCode, res.body).toBe(200);
      return read();
    };
    await remind();
    expect(await read()).toEqual({ expires: "2027-06-30", reminded: "2026-01-15 09:00" });
    const seen = [];
    seen.push(await patch({ name: "Renamed", autoJoin: false }));
    seen.push(await patch({ clientSecret: "another-secret-1111" }));
    await remind();
    seen.push(await patch({ secretExpiresAt: "2027-12-31" }));
    await remind();
    seen.push(await patch({ secretExpiresAt: null }));
    expect(seen).toEqual([
      { expires: "2027-06-30", reminded: "2026-01-15 09:00" },
      { expires: "2027-06-30", reminded: null },
      { expires: "2027-12-31", reminded: null },
      { expires: null, reminded: null },
    ]);
  });
});

describe("switching on and off", () => {
  it("refuses activation untested, then without a proven domain; audits only real changes", async () => {
    const owner = await k.owner();
    const c = await k.connect(owner.token, { enforce: false });
    const domain = domainName();
    const staff = await k.invite(owner, `staff@${domain}`);
    const start = (await k.audits(owner.user.tenantId)).length;
    const activate = async () => outcome(await k.call("POST", `${base}/${c.id}/activate`, owner.token));
    const deactivate = async () => outcome(await k.call("POST", `${base}/${c.id}/deactivate`, owner.token));

    expect(await activate()).toEqual(
      refused(409, "not_tested", "sign in once with Test before switching the connection on"),
    );
    await k.ctx().services.sql`update sso_connections set tested_at = now() where id = ${c.id}`;
    const record = await k.addDomain(owner.token, c.id, domain);
    const noDomain = refused(
      409,
      "no_proven_domain",
      "prove at least one email domain before switching the connection on",
    );
    expect(await activate()).toEqual(noDomain);
    k.publish(record);
    expect((await k.call("POST", `${base}/${c.id}/domains/${domain}/verify`, owner.token)).statusCode).toBe(200);

    // Switching on twice and off twice: only the changes are audited.
    const answers = [await activate(), await activate(), await deactivate(), await deactivate()];
    expect(
      answers.map((r) => [r.status, r.cache, (r.body as { connection: SsoConnectionView }).connection.active]),
    ).toEqual([
      [200, "no-store", true],
      [200, "no-store", true],
      [200, "no-store", false],
      [200, "no-store", false],
    ]);
    expect((await k.switches(c.id))!.active).toBe(false);
    expect((await k.audits(owner.user.tenantId)).slice(start)).toEqual([
      entry("sso.domain_added", c.id, owner.user.id, { domain }),
      entry("sso.domain_verified", c.id, owner.user.id, { domain }),
      entry("sso.connection_activated", c.id, owner.user.id),
      entry("sso.connection_deactivated", c.id, owner.user.id),
    ]);
    // Without company sign-in only, switching on or off signs nobody out.
    expect(await k.revoked([staff, owner.user.id])).toEqual([false, false]);
  });
});

describe("removing a connection", () => {
  it("removes it with its domains, releases the proven one and audits without details", async () => {
    const owner = await k.owner();
    const c = await k.connect(owner.token, { enforce: false });
    const proven = domainName();
    await k.prove(owner.token, c.id, proven);
    await k.addDomain(owner.token, c.id, domainName("pending"));
    const res = await k.call("DELETE", `${base}/${c.id}`, owner.token);
    expect(outcome(res)).toEqual({ status: 204, cache: "no-store", body: null });
    expect(await k.claim(proven)).toBeUndefined();
    expect(await k.domainRows(c.id)).toEqual([]);
    expect((await k.audits(owner.user.tenantId)).at(-1)).toEqual(entry("sso.connection_removed", c.id, owner.user.id));
    expect(outcome(await k.call("DELETE", `${base}/${c.id}`, owner.token))).toEqual(
      refused(404, "not_found", NOT_FOUND),
    );
  });
});
