/**
 * Shared by the pinning tests of modules/sso/routes.ts (sso-admin-pin-*.test.ts): the test app with a DNS double,
 * requests as an organisation's administrator, connections and domains made through the API, and readers for the
 * audit entries, the sign-out marks, the stored test sign-in and the domain directory across cells.
 */
import { randomBytes, randomUUID } from "node:crypto";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, expect } from "vitest";
import type { AuthResponse, Role, SsoConnectionView } from "@academy/contracts";
import { revokedKey } from "../src/auth/plugin.js";
import { bearer, createTestApp, saveSettings, signup, type TestContext } from "./helpers.js";

/** An organisation's owner (its only global administrator, owner@<slug>.test), signed in. */
export type Owner = AuthResponse & { slug: string };
/** The methods the pins send. */
export type Method = "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE";
/** One of the administration's routes as registered, and a request that reaches it. */
export interface RouteCase {
  method: Method;
  route: string;
  url: string;
  payload?: object;
}
/** One audit entry as the pins compare it. */
export interface AuditRow {
  action: string;
  target: string | null;
  actorId: string | null;
  details: Record<string, unknown>;
}

/** The text of no_administrator_left. */
export const NO_WAY_IN =
  "no administrator would keep a way in: sign in once with your own company account, " +
  "or test the connection with it, before company sign-in only applies";
/** The text of connection_exists (create and change). */
export const CONNECTION_EXISTS = "this directory or issuer is already connected to an organisation";
/** The text of not_found for a connection. */
export const NOT_FOUND = "sign-in connection not found";
/** The text of not_found for a domain. */
export const DOMAIN_NOT_FOUND = "domain not found";
/** The text of org_sign_in_disabled. */
export const DISABLED = "company sign-in is switched off on this platform";
/** The text of domain_taken. */
export const DOMAIN_TAKEN = "another sign-in connection already uses this domain";

/** What a reply came to: status, caching header and body (null when there is none). */
export const outcome = (res: LightMyRequestResponse) => ({
  status: res.statusCode,
  cache: res.headers["cache-control"],
  body: res.body ? (res.json() as unknown) : null,
});
/** The outcome of a refusal by the administration's routes, which never let a reply be stored. */
export const refused = (status: number, error: string, message: string) => ({
  status,
  cache: "no-store",
  body: { error, message },
});

/** A domain no other test uses. */
export const domainName = (prefix = "firm") => `${prefix}-${randomBytes(4).toString("hex")}.test`;

/** A service account key file as Google hands it out (the key itself is a stand-in). */
export const serviceAccountKey = (clientEmail = "reader@project.example.test") =>
  JSON.stringify({
    type: "service_account",
    client_email: clientEmail,
    private_key: "-----BEGIN PRIVATE KEY-----\nMIIstandin\n-----END PRIVATE KEY-----\n",
  });

/** The administration's eleven routes in the order they are registered, each with a request that reaches it. */
export function routeCases(id: string, domain: string): RouteCase[] {
  const c = `/v1/admin/sso/connections/${id}`;
  const create = { provider: "google", name: "Workspace", clientId: "g", clientSecret: "google-secret-1" };
  return [
    { method: "GET", route: "/v1/admin/sso", url: "/v1/admin/sso" },
    { method: "POST", route: "/v1/admin/sso/connections", url: "/v1/admin/sso/connections", payload: create },
    { method: "PATCH", route: "/v1/admin/sso/connections/:id", url: c, payload: { name: "Renamed" } },
    { method: "DELETE", route: "/v1/admin/sso/connections/:id", url: c },
    { method: "POST", route: "/v1/admin/sso/connections/:id/activate", url: `${c}/activate` },
    { method: "POST", route: "/v1/admin/sso/connections/:id/deactivate", url: `${c}/deactivate` },
    {
      method: "PUT",
      route: "/v1/admin/sso/connections/:id/directory",
      url: `${c}/directory`,
      payload: { key: serviceAccountKey(), admin: "admin@example.test" },
    },
    { method: "DELETE", route: "/v1/admin/sso/connections/:id/directory", url: `${c}/directory` },
    {
      method: "POST",
      route: "/v1/admin/sso/connections/:id/domains",
      url: `${c}/domains`,
      payload: { domain: domainName("extra") },
    },
    {
      method: "POST",
      route: "/v1/admin/sso/connections/:id/domains/:domain/verify",
      url: `${c}/domains/${domain}/verify`,
    },
    { method: "DELETE", route: "/v1/admin/sso/connections/:id/domains/:domain", url: `${c}/domains/${domain}` },
  ];
}

/** The DNS double: TXT records by name (each a list of chunks), and names whose lookup fails with a code. */
function dnsDouble(ctx: TestContext) {
  const records = new Map<string, string[][]>();
  const failures = new Map<string, string>();
  ctx.services.dns.resolveTxt = async (name) => {
    const code = failures.get(name) ?? (records.has(name) ? null : "ENOTFOUND");
    if (code) throw Object.assign(new Error(`queryTxt ${code} ${name}`), { code });
    return records.get(name)!;
  };
  return { records, failures };
}

/** Requests, fixtures and readers on one file's test app; registers the app's start and end with vitest. */
export function ssoPinKit() {
  let current: TestContext | undefined;
  let dns: ReturnType<typeof dnsDouble> | undefined;
  beforeAll(async () => {
    current = await createTestApp();
    dns = dnsDouble(current);
  }, 60_000);
  afterAll(async () => {
    await current?.close();
  });
  const ctx = () => current!;
  const sql = () => ctx().services.sql;
  const call = (method: Method, url: string, token?: string, payload?: object) =>
    ctx().app.inject({ method, url, ...(token ? { headers: bearer(token) } : {}), ...(payload ? { payload } : {}) });
  const connections = (id: string) => `/v1/admin/sso/connections/${id}`;

  /** Publishes a TXT record, whole or in the chunks given. */
  const publish = (record: { name: string; value: string }, chunks: string[] = [record.value]) =>
    void dns!.records.set(record.name, [chunks]);

  /** Adds a domain through the API and gives the TXT record it has to prove itself with. */
  async function addDomain(token: string, id: string, domain: string) {
    const res = await call("POST", `${connections(id)}/domains`, token, { domain });
    expect(res.statusCode, res.body).toBe(201);
    return (res.json().connection as SsoConnectionView).domains.find((d) => d.domain === domain)!.record;
  }

  return {
    ctx,
    call,
    publish,
    addDomain,
    /** Publishes one more TXT record under the same name. */
    publishToo: (record: { name: string; value: string }) =>
      void dns!.records.set(record.name, [...(dns!.records.get(record.name) ?? []), [record.value]]),
    /** Lets the lookup of `name` fail with Node's `code`; null lets it answer again. */
    failDns: (name: string, code: string | null) =>
      void (code ? dns!.failures.set(name, code) : dns!.failures.delete(name)),
    /** A new organisation; its owner signed in. */
    owner: (): Promise<Owner> => signup(ctx().app),
    /** Invites someone (no session) and gives their membership's id. */
    async invite(owner: Owner, email: string, roles: Role[] = ["student"]) {
      const res = await call("POST", "/v1/users", owner.token, { email, name: "Robin Example", roles });
      expect(res.statusCode, res.body).toBe(201);
      return res.json().user.id as string;
    },
    /** A Microsoft connection made through the API (company sign-in only unless `extra` says otherwise). */
    async connect(token: string, extra: object = {}) {
      const res = await call("POST", "/v1/admin/sso/connections", token, {
        provider: "microsoft",
        name: "Firmenkonto",
        directoryId: randomUUID(),
        clientId: "client-123",
        clientSecret: "a-very-secret-value-9876",
        ...extra,
      });
      expect(res.statusCode, res.body).toBe(201);
      return res.json().connection as SsoConnectionView;
    },
    /** Adds a domain, publishes its record and proves it. */
    async prove(token: string, id: string, domain: string) {
      publish(await addDomain(token, id, domain));
      const res = await call("POST", `${connections(id)}/domains/${domain}/verify`, token);
      expect(res.statusCode, res.body).toBe(200);
    },
    /** Marks the connection tested (as a test sign-in would) and switches it on through the API. */
    async switchOn(token: string, id: string) {
      await sql()`update sso_connections set tested_at = now() where id = ${id}`;
      const res = await call("POST", `${connections(id)}/activate`, token);
      expect(res.statusCode, res.body).toBe(200);
    },
    /** Stores a test sign-in's result where the sign-in keeps it for the lock-out guard. */
    markTested: (tenantId: string, id: string, result: { ok: boolean; email: string }) =>
      ctx().services.redis.set(`sso:test:${tenantId}:${id}`, JSON.stringify(result), "EX", 600),
    /** The organisation's company sign-in audit entries, oldest first. */
    audits: async (tenantId: string): Promise<AuditRow[]> => {
      const db = sql();
      return [
        ...(await db<AuditRow[]>`select action, target, actor_id, details from audit_log
          where tenant_id = ${tenantId} and action like 'sso.%' order by seq`),
      ];
    },
    /** Whether each membership's sessions were ended (the mark revokeTokens sets). */
    revoked: async (ids: string[]) =>
      Promise.all(ids.map(async (id) => (await ctx().services.redis.get(revokedKey(id))) !== null)),
    /** The cross-cell directory's entry for a domain, if any. */
    claim: async (domain: string) => {
      const entry = await ctx().services.domains.find(domain);
      return entry ? { tenantId: entry.tenantId, connectionId: entry.connectionId, cellId: entry.cellId } : undefined;
    },
    /** The id of the cell the test app runs as, which every claim it makes names. */
    cell: () => ctx().services.directory.self.id,
    /** The connection's switches as stored. */
    async switches(id: string) {
      const db = sql();
      const [row] = await db<{ active: boolean; enforce: boolean; tested: boolean; issuer: string }[]>`
        select active, enforce, tested_at is not null as tested, issuer from sso_connections where id = ${id}`;
      return row;
    },
    /** The connection's domains as stored, by name. */
    async domainRows(id: string) {
      const db = sql();
      return [
        ...(await db<{ domain: string; token: string; verified: boolean }[]>`
          select domain, token, verified_at is not null as verified from sso_domains
          where connection_id = ${id} order by domain`),
      ];
    },
    /** Runs `fn` with company sign-in switched off on the platform, and on again afterwards. */
    async platformOff(fn: () => Promise<void>) {
      await saveSettings(sql(), { orgSignIn: false }, null);
      try {
        await fn();
      } finally {
        await saveSettings(sql(), { orgSignIn: true }, null);
      }
    },
  };
}
