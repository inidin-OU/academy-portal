/** Company sign-in with SAML 2.0: metadata, the request, the answer, and administrators' tests. */
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import type { SsoTestResult } from "@academy/contracts";
import { hash, samlClient, samlUrls, SAML_TTL, validateSamlResponse } from "../../auth/saml.js";
import { domainOf } from "../../auth/sso.js";
import { loadSettings, platformPolicy } from "../../auth/platform.js";
import { sessionIssuer } from "../../auth/session.js";
import { withTenant, isUniqueViolation, type Sql } from "../../db/client.js";
import { forbidden, HttpError } from "../../errors.js";
import type { Config } from "../../config.js";
import type { Keyring } from "../../crypto/keyring.js";
import type { CellDirectory } from "../../cells/directory.js";
import type { IdentityDirectory } from "../../cells/identities.js";
import { F_SECRET, type ConnectionRow } from "./repo.js";
import { markTested, ssoAddresses, type SamlAddresses } from "./addresses.js";
import { addMember, companyAccount, membershipOf } from "./people.js";

interface State {
  connectionId: string;
  tenantId: string;
  revision: number;
  requestId: string;
  browserHash: string;
  intent: "login" | "test";
  actorId?: string;
  /** The addresses sent in the request, which the answer must name (ADR 0501: old ones until a move is confirmed). */
  urls?: SamlAddresses;
  /** A test of the new addresses after a move: when it works, the connection switches to them. */
  confirmAddress?: boolean;
}
/** What an administrator's SAML test carries from the portal to the browser's start. */
interface TestTicket {
  connectionId: string;
  tenantId: string;
  actorId: string;
  revision: number;
  confirmAddress?: boolean;
}
interface Deps {
  sql: Sql;
  redis: Redis;
  config: Config;
  keyring: Keyring;
  directory: CellDirectory;
  identities: IdentityDirectory;
}
const Id = z.object({ id: z.uuid() });
const Ticket = z.string().regex(/^[a-f0-9]{48}$/);
const cookieName = (relay: string) => "__Secure-academy_saml_" + relay;
const cookie = (relay: string, value: string, age = SAML_TTL) =>
  cookieName(relay) + "=" + value + "; Path=/v1/auth/saml/; HttpOnly; Secure; SameSite=None; Max-Age=" + age;
/** Throws unless the person is still an active administrator of the organisation (tests run as them). */
export async function currentSamlAdmin(sql: Sql, tenantId: string, userId: string) {
  const [user] = await sql`select id from users where id = ${userId} and tenant_id = ${tenantId}
    and erased_at is null and suspended_at is null and not external and roles && array['global_admin', 'org_admin']`;
  if (!user) throw forbidden();
}
/** Navigation sets the browser cookie on the API origin; the admin's bearer request never needs cookies. */
export async function samlTestStart(
  deps: Pick<Deps, "sql" | "redis" | "config">,
  c: ConnectionRow,
  actorId: string,
  confirmAddress = false,
) {
  await currentSamlAdmin(deps.sql, c.tenantId, actorId);
  if (!(await loadSettings(deps.sql, deps.config.allowSignup)).orgSignIn)
    throw new HttpError(403, "org_sign_in_disabled", "company sign-in is disabled");
  const ticket = randomBytes(24).toString("hex");
  await deps.redis.set(
    "saml:test-start:" + ticket,
    JSON.stringify({ connectionId: c.id, tenantId: c.tenantId, actorId, revision: c.revision, confirmAddress }),
    "EX",
    120,
  );
  // On the host the answer reaches, where the browser's cookie is set (ADR 0501).
  return {
    url: ssoAddresses(deps.config).base(c, confirmAddress) + "/v1/auth/saml/" + c.id + "/test-start?ticket=" + ticket,
  };
}
/** Registers the SAML sign-in routes, the onSend headers and the form parser for the answer. */
export async function samlSignInRoutes(app: FastifyInstance, deps: Deps) {
  const ctx = samlSignInContext(app, deps);
  registerSamlParsing(app);
  registerSamlStart(app, ctx);
  registerSamlAnswer(app, ctx);
}

/** The session issuer, lookups, the SAML client and the request step, built once per registration. */
function samlSignInContext(app: FastifyInstance, deps: Deps) {
  const { sql, redis, config, keyring, directory, identities } = deps;
  const issue = sessionIssuer(app, sql, directory.self.id, platformPolicy(sql, config.allowSignup));
  const [people, addresses] = [{ sql, redis, identities, cellId: directory.self.id }, ssoAddresses(config)];
  const enabled = async () => (await loadSettings(sql, config.allowSignup)).orgSignIn;
  const toWeb = (path: string, params: Record<string, string>) =>
    config.webUrl + path + "#" + new URLSearchParams(params);
  const failure = (reply: FastifyReply, code = "saml_failed") => reply.redirect(toWeb("/login", { error: code }), 303);
  const connection = async (id: string) =>
    (await sql<ConnectionRow[]>`select * from sso_connections where id = ${id} and provider = 'saml'`)[0];
  const client = async (c: ConnectionRow, requestId?: string, metadataOnly = false, urls = addresses.saml(c)) => {
    const privateKey = await withTenant(sql, { tenantId: c.tenantId }, (tx) =>
      keyring.decrypt(tx, c.tenantId, F_SECRET, c.clientSecret),
    );
    return samlClient({
      id: c.id,
      issuer: c.issuer,
      ...urls,
      settings: c.samlConfig!,
      privateKey,
      redis,
      requestId,
      metadataOnly,
    });
  };
  async function begin(c: ConnectionRow, reply: FastifyReply, actorId?: string, confirmAddress = false) {
    const relay = randomBytes(24).toString("hex"),
      browser = randomBytes(32).toString("hex"),
      requestId = "_" + randomBytes(24).toString("hex");
    const urls = addresses.saml(c, confirmAddress);
    const engine = await client(c, requestId, false, urls);
    const url = await engine.getAuthorizeUrlAsync(relay, {});
    const state: State = {
      connectionId: c.id,
      tenantId: c.tenantId,
      revision: c.revision,
      requestId,
      browserHash: hash(browser),
      intent: actorId ? "test" : "login",
      ...(actorId ? { actorId, confirmAddress } : {}),
      urls,
    };
    await redis.set("saml:state:" + relay, JSON.stringify(state), "EX", SAML_TTL);
    reply.header("Set-Cookie", cookie(relay, browser));
    return reply.redirect(url, 302);
  }
  return { sql, redis, config, issue, people, enabled, toWeb, failure, connection, client, begin };
}

type SamlCtx = ReturnType<typeof samlSignInContext>;

/** No caching or referrer on any answer, and the identity provider's form post as a plain object. */
function registerSamlParsing(app: FastifyInstance) {
  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("Cache-Control", "no-store").header("Referrer-Policy", "no-referrer");
    return payload;
  });
  app.addContentTypeParser(
    "application/x-www-form-urlencoded",
    { parseAs: "string", bodyLimit: 384000 },
    (_req, body, done) => {
      const form = new URLSearchParams(body as string);
      if (form.getAll("SAMLResponse").length !== 1 || form.getAll("RelayState").length !== 1)
        return done(new HttpError(400, "saml_failed", "invalid SAML response"));
      done(null, { SAMLResponse: form.get("SAMLResponse"), RelayState: form.get("RelayState") });
    },
  );
}

/** The service provider metadata, the sign-in start and an administrator's test start. */
function registerSamlStart(app: FastifyInstance, ctx: SamlCtx) {
  const { sql, redis, enabled, failure, connection, client, begin } = ctx;
  app.get("/v1/auth/saml/:id/metadata", async (req, reply) => {
    const { id } = Id.parse(req.params),
      c = await connection(id);
    if (!c || !(await enabled())) return reply.code(404).send({ error: "not_found" });
    const engine = await client(c, undefined, true);
    return reply
      .type("application/samlmetadata+xml")
      .send(engine.generateServiceProviderMetadata(c.samlConfig!.spCertificate, c.samlConfig!.spCertificate));
  });
  app.get("/v1/auth/saml/:id/start", async (req, reply) => {
    const { id } = Id.parse(req.params),
      c = await connection(id);
    if (!c?.active || !(await enabled())) return failure(reply, "sso_unavailable");
    try {
      return await begin(c, reply);
    } catch {
      return failure(reply);
    }
  });
  app.get("/v1/auth/saml/:id/test-start", async (req, reply) => {
    const { id } = Id.parse(req.params),
      query = z.object({ ticket: Ticket }).parse(req.query);
    const raw = await redis.getdel("saml:test-start:" + query.ticket);
    if (!raw || !(await enabled())) return failure(reply, "sso_expired");
    const ticket = JSON.parse(raw) as TestTicket;
    const c = await connection(id);
    if (!c || c.id !== ticket.connectionId || c.tenantId !== ticket.tenantId || c.revision !== ticket.revision)
      return failure(reply, "sso_unavailable");
    try {
      await currentSamlAdmin(sql, c.tenantId, ticket.actorId);
      return await begin(c, reply, ticket.actorId, ticket.confirmAddress);
    } catch {
      return failure(reply);
    }
  });
}

/** The identity provider's answer (assertion consumer service): a session or a test result. */
function registerSamlAnswer(app: FastifyInstance, ctx: SamlCtx) {
  const { sql, redis, config, issue, people, enabled, toWeb, failure, connection, client } = ctx;
  app.post("/v1/auth/saml/:id/acs", { bodyLimit: 384000 }, async (req, reply) => {
    const { id } = Id.parse(req.params);
    const body = z.object({ SAMLResponse: z.string().min(1).max(350000), RelayState: Ticket }).safeParse(req.body);
    if (!body.success) return failure(reply);
    const relay = body.data.RelayState,
      key = "saml:state:" + relay,
      raw = await redis.get(key);
    if (!raw) return failure(reply, "sso_expired");
    const state = JSON.parse(raw) as State;
    const browser =
      (req.headers.cookie ?? "")
        .split(";")
        .map((s) => s.trim())
        .find((s) => s.startsWith(cookieName(relay) + "="))
        ?.split("=")[1] ?? "";
    if (state.connectionId !== id || !timingSafeEqual(Buffer.from(hash(browser)), Buffer.from(state.browserHash)))
      return failure(reply);
    const c = await connection(id);
    if (!c || c.tenantId !== state.tenantId || c.revision !== state.revision || !(await enabled()))
      return failure(reply, "sso_unavailable");
    const testDone = async (result: SsoTestResult) => {
      await redis.set("sso:test:" + state.tenantId + ":" + id, JSON.stringify(result), "EX", SAML_TTL);
      return reply.redirect(config.webUrl + "/admin/sign-in?" + new URLSearchParams({ sso_test: id }), 303);
    };
    try {
      const urls = state.urls ?? samlUrls(config.cell.apiUrl, id);
      const result = await validateSamlResponse(await client(c, undefined, false, urls), body.data.SAMLResponse, {
        ...urls,
        issuer: c.issuer,
        requestId: state.requestId,
        settings: c.samlConfig!,
      });
      if (!(await redis.getdel(key))) return failure(reply, "sso_expired");
      const replay = "saml:assertion:" + c.tenantId + ":" + hash(c.issuer + "\n" + result.assertionId);
      if (!(await redis.set(replay, "1", "EX", SAML_TTL + 60, "NX"))) return failure(reply);
      reply.header("Set-Cookie", cookie(relay, "", 0));
      const outcome = await withTenant(sql, { tenantId: c.tenantId }, async (tx) => {
        // SHARE blocks configuration/deactivation until session issuance, while allowing identity FK checks.
        const [fresh] =
          state.intent === "test"
            ? await tx<ConnectionRow[]>`select * from sso_connections where id = ${id} for update`
            : await tx<ConnectionRow[]>`select * from sso_connections where id = ${id} for share`;
        if (!fresh || fresh.revision !== state.revision || fresh.provider !== "saml" || !(await enabled()))
          throw new Error("configuration changed");
        const proven = await tx<
          { domain: string }[]
        >`select domain from sso_domains where connection_id = ${id} and verified_at is not null for share`;
        const allowed = proven.some((d) => d.domain === domainOf(result.person.email));
        if (state.intent === "test") {
          await currentSamlAdmin(sql, c.tenantId, state.actorId!);
          await markTested(tx, c, state.actorId!, state.confirmAddress && { entityId: urls.entityId });
          return {
            test: {
              ok: true,
              email: result.person.email,
              name: result.person.name,
              domainProven: allowed,
              at: new Date().toISOString(),
            } satisfies SsoTestResult,
          };
        }
        if (!fresh.active) return { error: "sso_unavailable" };
        if (!allowed) return { error: "sso_domain_not_allowed" };
        if (!fresh.autoJoin) {
          // Account identities are owner-only (ADR 0023); keep the membership query tenant-scoped.
          const [linked] = await sql<{ accountId: string }[]>`select account_id from user_identities
            where provider = 'sso' and connection_id = ${id} and subject = ${result.person.subject}`;
          const invited = await tx`select id from users where tenant_id = ${c.tenantId} and erased_at is null and
            (email = ${result.person.email} or account_id = ${linked?.accountId ?? null})`;
          if (!invited.length) return { error: "sso_not_invited" };
        }
        const account = await companyAccount(people, fresh, result.person);
        let user = await membershipOf(sql, fresh, account);
        if (!user) {
          if (!fresh.autoJoin) return { error: "sso_not_invited" };
          user = await addMember(people, fresh, account, true);
        }
        if (user.suspendedAt || user.erasedAt || user.external) return { error: "sso_unavailable" };
        const session = await issue(user, { sso: true });
        return { token: session.token };
      });
      if (outcome.test) return testDone(outcome.test);
      if (outcome.error) return failure(reply, outcome.error);
      return reply.redirect(toWeb("/auth/callback", { token: outcome.token! }), 303);
    } catch (err) {
      // Never log raw XML, attributes, signatures, or provider error text.
      req.log.warn({ connection: id }, "SAML sign-in rejected");
      const code = isUniqueViolation(err) ? "account_exists" : "saml_failed";
      return state.intent === "test"
        ? testDone({ ok: false, error: code, at: new Date().toISOString() })
        : failure(reply, code);
    }
  });
}
