/** Company sign-in (OpenID Connect) and the Teams tab's sign-in: finding, testing, the answer, the session. */
import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import { decodeJwt } from "jose";
import {
  SsoTestRequest,
  TeamsSessionRequest,
  type OrgSignInPage,
  type SsoDiscovery,
  type SsoTestResult,
} from "@academy/contracts";
import { withTenant, isUniqueViolation, type Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { loadUser, sessionIssuer } from "../../auth/session.js";
import { loadSettings, platformPolicy } from "../../auth/platform.js";
import { pkcePair } from "../../auth/oauth.js";
import {
  authorizeUrl,
  companyIdentity,
  discover,
  domainOf,
  signedInClaims,
  SsoError,
  type CompanyIdentity,
} from "../../auth/sso.js";
import { misdirected, type CellDirectory } from "../../cells/directory.js";
import type { DomainDirectory } from "../../cells/domains.js";
import type { IdentityDirectory } from "../../cells/identities.js";
import type { Keyring } from "../../crypto/keyring.js";
import type { Config } from "../../config.js";
import { F_SECRET, directoryOf, type ConnectionRow } from "./repo.js";
import { addMember, companyAccount, membershipOf } from "./people.js";
import { teamsFromGroups } from "../teams/directory.js";
import { currentSamlAdmin, samlTestStart } from "./saml-signin.js";
import { markTested, ssoAddresses } from "./addresses.js";
import { ownApiUrls } from "../../config-host-move.js";
import { applicationIdUri, teamsIdentity } from "../../msteams/service.js";

const STATE_TTL = 600;
const TEST_TTL = 600;

interface SsoState {
  connectionId: string;
  tenantId: string;
  verifier: string;
  nonce: string;
  /** test: an administrator checks the connection; nothing is created. */
  intent: "login" | "test";
  actorId?: string;
  /** The redirect URI sent to the provider, which the code exchange must name again (ADR 0501). */
  redirectUri?: string;
  /** A test of the new addresses after a move: when it works, the connection switches to them. */
  confirmAddress?: boolean;
}

const IdParams = z.object({ id: z.uuid() });
const StartQuery = z.object({ login_hint: z.email().optional() });
const DiscoverQuery = z.object({ email: z.email() });
const SlugParams = z.object({ slug: z.string().min(1).max(100) });

/**
 * Signing in with an organisation's company sign-in (OpenID Connect code flow with PKCE against
 * the organisation's own app registration). The address must lie in one of the connection's
 * proven domains. The person's account is the one already connected to this company identity,
 * else the one with the address (the company vouches for the mailbox), else a new one; they
 * enter their membership, or join with the connection's roles when it lets staff join.
 */
export async function ssoSignInRoutes(app: FastifyInstance, deps: SignInDeps) {
  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("Cache-Control", "no-store").header("Referrer-Policy", "no-referrer");
    return payload;
  });
  const ctx = ssoSignInContext(app, deps);
  registerFinding(app, ctx);
  registerTesting(app, ctx);
  registerCallback(app, ctx);
  registerTeamsSession(app, ctx);
}

/** What the company sign-in routes need from the server. */
interface SignInDeps {
  sql: Sql;
  redis: Redis;
  config: Config;
  keyring: Keyring;
  directory: CellDirectory;
  domains: DomainDirectory;
  identities: IdentityDirectory;
}

/** The session issuer, lookups and the two shared steps (begin, enter), built once per registration. */
function ssoSignInContext(
  app: FastifyInstance,
  { sql, redis, config, keyring, directory, domains, identities }: SignInDeps,
) {
  const issue = sessionIssuer(app, sql, directory.self.id, platformPolicy(sql, config.allowSignup));
  const people = { sql, redis, identities, cellId: directory.self.id };
  const addresses = ssoAddresses(config);
  const toWeb = (path: string, params: Record<string, string>) =>
    `${config.webUrl}${path}#${new URLSearchParams(params)}`;
  const enabled = async () => (await loadSettings(sql, config.allowSignup)).orgSignIn;
  const startUrl = (id: string, loginHint?: string) =>
    `${config.cell.apiUrl}/v1/auth/sso/${id}/start${loginHint ? `?${new URLSearchParams({ login_hint: loginHint })}` : ""}`;

  /** Connections are looked up across tenants before anyone is signed in (owner connection, like LTI platforms). */
  const connection = async (id: string) => {
    const [c] = await sql<ConnectionRow[]>`select * from sso_connections where id = ${id}`;
    return c ?? null;
  };
  const provenDomains = async (connectionId: string) =>
    (
      await sql<
        { domain: string }[]
      >`select domain from sso_domains where connection_id = ${connectionId} and verified_at is not null`
    ).map((d) => d.domain);

  async function begin(
    c: ConnectionRow,
    state: Omit<SsoState, "verifier" | "nonce" | "connectionId" | "tenantId" | "redirectUri">,
    loginHint?: string,
  ): Promise<string> {
    const provider = await discover(c.issuer, config.ssoAllowHttp);
    const redirectUri = addresses.oidc(c, state.confirmAddress);
    const { verifier, challenge } = pkcePair();
    const id = randomBytes(24).toString("base64url");
    const nonce = randomBytes(16).toString("base64url");
    const saved: SsoState = { ...state, connectionId: c.id, tenantId: c.tenantId, verifier, nonce, redirectUri };
    await redis.set(`sso:state:${id}`, JSON.stringify(saved), "EX", STATE_TTL);
    const [domainHint] = c.provider === "google" ? await provenDomains(c.id) : [];
    return authorizeUrl(provider, {
      clientId: c.clientId,
      redirectUri,
      state: id,
      nonce,
      challenge,
      loginHint,
      domainHint,
      google: c.provider === "google",
    });
  }

  /**
   * The shared end of a company sign-in, from the browser or the Teams tab: the address in a proven
   * domain, the person's account and membership (joining when the connection lets staff join), and
   * the directory's groups as teams.
   */
  type Entered =
    | { user: NonNullable<Awaited<ReturnType<typeof membershipOf>>>; error?: undefined }
    | { error: string; user?: undefined };
  async function enter(c: ConnectionRow, person: CompanyIdentity): Promise<Entered> {
    const proven = await provenDomains(c.id);
    const allowed = proven.includes(domainOf(person.email)) && (!person.workspace || proven.includes(person.workspace));
    if (!c.active || !(await enabled())) return { error: "sso_unavailable" };
    if (!allowed) return { error: "sso_domain_not_allowed" };
    const account = await companyAccount(people, c, person);
    let user = await membershipOf(sql, c, account);
    // Suspended by the directory (SCIM) or the HR system: the company sign-in doesn't let them back in, as with SAML.
    if (user?.suspendedAt) return { error: "sso_unavailable" };
    if (!user) {
      if (!c.autoJoin) return { error: "sso_not_invited" };
      try {
        user = await addMember(people, c, account, true);
      } catch (err) {
        // Someone with this address is already here without an account (an LMS-created person).
        if (isUniqueViolation(err)) return { error: "account_exists" };
        throw err;
      }
    }
    // The directory's groups decide the person's teams (and the roles they give) from now on.
    if (person.groups && (await teamsFromGroups(sql, redis, c, user.id, person.groups)))
      user = (await loadUser(sql, user.id))!;
    return { user };
  }

  const steps = { issue, addresses, toWeb, enabled, startUrl, connection, provenDomains, begin, enter };
  return { sql, redis, config, keyring, directory, domains, identities, ...steps };
}

type SignInCtx = ReturnType<typeof ssoSignInContext>;

/** Finding the company sign-in: by address, by organisation, and its start. */
function registerFinding(app: FastifyInstance, ctx: SignInCtx) {
  const { sql, directory, domains, addresses, toWeb, enabled, startUrl, connection, begin } = ctx;
  // ── Finding the company sign-in ─────────────────────────────────────────

  app.get("/v1/auth/sso/discover", async (req): Promise<SsoDiscovery> => {
    const { email } = DiscoverQuery.parse(req.query);
    const entry = (await enabled()) ? await domains.find(domainOf(email)) : undefined;
    const cell = entry && directory.cell(entry.cellId);
    if (!entry || !cell) throw noCompanySignIn();
    if (directory.isLocal(entry.cellId)) {
      const c = await connection(entry.connectionId);
      if (!c?.active) throw noCompanySignIn();
    }
    return {
      startUrl: `${cell.apiUrl}/v1/auth/sso/${entry.connectionId}/start?${new URLSearchParams({ login_hint: email.toLowerCase() })}`,
    };
  });

  app.get("/v1/public/orgs/:slug/sign-in", async (req, reply): Promise<OrgSignInPage | void> => {
    const { slug } = SlugParams.parse(req.params);
    const [tenant] = await sql<{ id: string; name: string }[]>`select id, name from tenants where slug = ${slug}`;
    if (!tenant) {
      const entry = await directory.lookupSlug(slug);
      const cell = entry && !directory.isLocal(entry.cellId) ? directory.cell(entry.cellId) : undefined;
      if (cell) return reply.status(421).send(misdirected(cell));
      throw notFound("organisation");
    }
    const organisation = { name: tenant.name };
    if (!(await enabled())) return { organisation, options: [] };
    const rows = await sql<
      ConnectionRow[]
    >`select * from sso_connections where tenant_id = ${tenant.id} and active order by created_at`;
    return {
      organisation,
      options: rows.map((c) => ({ id: c.id, provider: c.provider, name: c.name, startUrl: startUrl(c.id) })),
    };
  });

  app.get("/v1/auth/sso/:id/start", async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const { login_hint } = StartQuery.parse(req.query);
    const c = await connection(id);
    if (!c?.active || !(await enabled())) return reply.redirect(toWeb("/login", { error: "sso_unavailable" }), 302);
    // SAML on the host its answer reaches: the browser's cookie must be there (ADR 0501).
    if (c.provider === "saml") return reply.redirect(`${addresses.base(c)}/v1/auth/saml/${c.id}/start`, 302);
    try {
      return reply.redirect(await begin(c, { intent: "login" }, login_hint), 302);
    } catch (err) {
      req.log.warn({ err, connection: id }, "company sign-in could not start");
      return reply.redirect(toWeb("/login", { error: "sso_failed" }), 302);
    }
  });
}

/** Administrators test a connection and read the result. */
function registerTesting(app: FastifyInstance, ctx: SignInCtx) {
  const { sql, redis, config, addresses, begin } = ctx;
  // ── Testing a connection (administrators) ───────────────────────────────

  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };

  app.post("/v1/admin/sso/connections/:id/test", admins, async (req): Promise<{ url: string }> => {
    const { id } = IdParams.parse(req.params);
    const c = await withTenant(
      sql,
      { tenantId: req.user.tid },
      async (tx) => (await tx<ConnectionRow[]>`select * from sso_connections where id = ${id}`)[0],
    );
    if (!c) throw notFound("sign-in connection");
    // After a move: the new addresses, while the connection still sends its old ones (ADR 0501).
    const confirmAddress = parseBody(SsoTestRequest, req.body ?? {}).address === "new" && addresses.onOld(c);
    if (c.provider === "saml") return samlTestStart({ sql, redis, config }, c, req.user.sub, confirmAddress);
    try {
      return { url: await begin(c, { intent: "test", actorId: req.user.sub, confirmAddress }) };
    } catch (err) {
      req.log.warn({ err, connection: id }, "company sign-in test could not start");
      throw new HttpError(
        422,
        "sso_discovery_failed",
        "the provider's OpenID configuration could not be read; check the directory or issuer",
      );
    }
  });

  app.get("/v1/admin/sso/connections/:id/test", admins, async (req): Promise<{ result: SsoTestResult | null }> => {
    const { id } = IdParams.parse(req.params);
    await currentSamlAdmin(sql, req.user.tid, req.user.sub);
    const raw = await redis.get(`sso:test:${req.user.tid}:${id}`);
    return { result: raw ? (JSON.parse(raw) as SsoTestResult) : null };
  });
}

/** The provider's answer: a test result, or a session. */
function registerCallback(app: FastifyInstance, ctx: SignInCtx) {
  const { sql, redis, config, keyring, issue, addresses, toWeb, connection, provenDomains, enter } = ctx;
  // ── The provider's answer ───────────────────────────────────────────────

  app.get("/v1/auth/sso/callback", async (req, reply) => {
    const q = req.query as { code?: string; state?: string; error?: string };
    const raw = q.state ? await redis.getdel(`sso:state:${q.state}`) : null;
    if (!raw) return reply.redirect(toWeb("/login", { error: "sso_expired" }), 302);
    const state = JSON.parse(raw) as SsoState;
    const c = await connection(state.connectionId);
    const testDone = (result: SsoTestResult) =>
      redis
        .set(`sso:test:${state.tenantId}:${state.connectionId}`, JSON.stringify(result), "EX", TEST_TTL)
        .then(() =>
          reply.redirect(
            `${config.webUrl}/admin/sign-in?${new URLSearchParams({ sso_test: state.connectionId })}`,
            302,
          ),
        );
    const fail = (code: string) =>
      state.intent === "test"
        ? testDone({ ok: false, error: code, at: new Date().toISOString() })
        : reply.redirect(toWeb("/login", { error: code }), 302);
    if (!c || c.tenantId !== state.tenantId) return fail("sso_unavailable");
    if (c.provider === "saml") return fail("sso_unavailable");
    if (q.error || !q.code) return fail("sso_cancelled");

    let person: CompanyIdentity;
    try {
      const secret = await withTenant(sql, { tenantId: c.tenantId }, (tx) =>
        keyring.decrypt(tx, c.tenantId, F_SECRET, c.clientSecret),
      );
      const provider = await discover(c.issuer, config.ssoAllowHttp);
      const claims = await signedInClaims(provider, {
        algorithms: config.oidcIdTokenAlgorithms,
        code: q.code,
        verifier: state.verifier,
        redirectUri: state.redirectUri ?? addresses.redirectUri,
        clientId: c.clientId,
        clientSecret: secret,
        nonce: state.nonce,
      });
      person = companyIdentity(c.provider, claims, directoryOf(c.issuer));
    } catch (err) {
      req.log.warn({ err, connection: c.id }, "company sign-in failed");
      return fail(err instanceof SsoError ? err.code : "sso_failed");
    }
    const proven = await provenDomains(c.id);
    const allowed = proven.includes(domainOf(person.email)) && (!person.workspace || proven.includes(person.workspace));

    if (state.intent === "test") {
      await withTenant(sql, { tenantId: c.tenantId }, (tx) =>
        markTested(tx, c, state.actorId ?? null, state.confirmAddress && {}),
      );
      return testDone({
        ok: true,
        email: person.email,
        name: person.name,
        domainProven: allowed,
        at: new Date().toISOString(),
      });
    }

    let entered: Awaited<ReturnType<typeof enter>>;
    try {
      entered = await enter(c, person);
    } catch (err) {
      if (err instanceof SsoError) return fail(err.code);
      throw err;
    }
    if (!entered.user) return fail(entered.error);
    const session = await issue(entered.user, { sso: true });
    return reply.redirect(toWeb("/auth/callback", { token: session.token }), 302);
  });
}

/** The Teams tab's token becomes a session. */
function registerTeamsSession(app: FastifyInstance, ctx: SignInCtx) {
  const { sql, config, issue, enter } = ctx;
  /**
   * The Teams tab (ADR 0072): the token Teams gives it, issued for the organisation's own Entra
   * app, becomes a session by the same rules as the company sign-in in the browser.
   */
  app.post("/v1/auth/teams/session", async (req) => {
    const { token } = parseBody(TeamsSessionRequest, req.body);
    let unverified: { aud?: unknown; tid?: unknown };
    try {
      unverified = decodeJwt(token);
    } catch {
      throw new HttpError(401, "sso_failed", "not a Microsoft token");
    }
    const audiences = Array.isArray(unverified.aud) ? unverified.aud.map(String) : [String(unverified.aud)];
    const rows = await sql<
      ConnectionRow[]
    >`select c.* from sso_connections c join teams_apps a on a.connection_id = c.id and a.tenant_id = c.tenant_id where c.provider = 'microsoft'`;
    const c = rows.find(
      (r) =>
        directoryOf(r.issuer) === unverified.tid &&
        audiences.some(
          (a) => a === r.clientId || ownApiUrls(config, "").some((u) => a === applicationIdUri(u, r.clientId)),
        ),
    );
    if (!c) throw new HttpError(401, "teams_not_set_up", "This organisation has not set up the Teams app.");
    let person: CompanyIdentity;
    try {
      person = await teamsIdentity(config, c, token);
    } catch (err) {
      req.log.warn({ err, connection: c.id }, "Teams sign-in failed");
      throw new HttpError(401, err instanceof SsoError ? err.code : "sso_failed", "The Teams token was not accepted.");
    }
    const entered = await enter(c, person);
    if (!entered.user) throw new HttpError(403, entered.error, "This person cannot sign in here.");
    // Known by the Entra object id from now on, so the activity feed reaches them.
    await withTenant(
      sql,
      { tenantId: c.tenantId },
      (tx) => tx`insert into teams_members (tenant_id, user_id, aad_object_id)
      values (${c.tenantId}, ${entered.user.id}, ${person.subject}) on conflict (tenant_id, user_id) do update set aad_object_id = excluded.aad_object_id, seen_at = now()`,
    );
    return issue(entered.user, { sso: true });
  });
}

const noCompanySignIn = () => new HttpError(404, "no_company_sign_in", "there is no company sign-in for this address");
