/** Personal access tokens: making, resolving (API and Git) and revoking them, and their routes. */
import { createHash, randomBytes } from "node:crypto";
import { contractEnded } from "../organisation/contract-end.js";
import { refuseAgentsOff } from "./agent-rule.js";
import { refuseLmsGuest } from "../../auth/lms-guests.js";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  CreateAccessTokenRequest,
  type AccessTokenScope,
  type OAuthScope,
  type AccessTokenView,
  type CreatedAccessToken,
  type OrganisationAccessTokenView,
  type Role,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { requirePermission, type Claims } from "../../auth/plugin.js";
import type { Config } from "../../config.js";
import type { Redis } from "ioredis";
import type { TwoStep } from "../../auth/mfa.js";
import type { Passkeys } from "../../auth/passkeys.js";
import { confirmPerson, RECENT_SIGN_IN_SECONDS, sessionAccount } from "../../auth/confirm.js";

/**
 * Personal access tokens: `acad_<cell>_<secret>`. The cell id lets any cell route a token to
 * the one that issued it; only a sha256 is stored. A token acts as its owner with the owner's
 * current role, so a role change or erasure takes effect at once.
 */

const PREFIX = "acad_";
const MAX_ACTIVE = 20;

/** The sha256 that is stored instead of the token. */
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** A fresh token for this cell: `acad_<cell>_<secret>`. */
export function newToken(cellId: string): string {
  return `${PREFIX}${cellId}_${randomBytes(32).toString("base64url")}`;
}

/** The cell a token belongs to, or null when it isn't an access token. */
export function tokenCell(token: string): string | null {
  const m = /^acad_([a-z0-9-]{1,40})_[A-Za-z0-9_-]{43}$/.exec(token);
  return m ? m[1]! : null;
}

interface TokenRow {
  id: string;
  name: string;
  prefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  readOnly: boolean;
  scope: AccessTokenScope;
}

const toView = (r: TokenRow): AccessTokenView => ({
  id: r.id,
  name: r.name,
  prefix: r.prefix,
  createdAt: r.createdAt.toISOString(),
  lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
  expiresAt: r.expiresAt?.toISOString() ?? null,
  readOnly: r.readOnly,
  scope: r.scope,
});

/**
 * Resolves a token to its owner's current claims (owner connection: no tenant is known yet).
 * Expired, revoked, and erased owners' tokens resolve to null. A platform account's token gives an
 * account session (no organisation).
 */
export const resolveToken = (sql: Sql, token: string, cellId: string) =>
  resolveTokenHash(sql, hashToken(token), cellId);

/** The same by the token's stored hash: an upload link (ADR 0504) checks its token again when it is used. */
export async function resolveTokenHash(sql: Sql, hash: string, cellId: string): Promise<Claims | null> {
  const [acc] = await sql<AccountTokenRow[]>`
    select t.id as token_id, t.last_used_at, t.read_only, t.oauth_scopes, c.first_party, t.client_id, a.id, a.name, a.email, t.device_id, d.dpop_jkt
    from account_access_tokens t join accounts a on a.id = t.account_id left join oauth_clients c on c.id = t.client_id
      left join app_devices d on d.id = t.device_id
    where t.token_hash = ${hash} and t.scope = 'api' and t.revoked_at is null and (t.expires_at is null or t.expires_at > now()) and a.tenant_id is null
      and (t.device_id is null or (d.revoked_at is null and d.dpop_jkt is not null))
  `;
  if (acc) return accountTokenClaims(sql, acc, cellId);
  const [row] = await sql<
    (Claims & {
      tokenId: string;
      lastUsedAt: Date | null;
      readOnly: boolean;
      oauthScopes: OAuthScope[] | null;
      firstParty: boolean | null;
      oc: string | null;
      deviceId: string | null;
      dpopJkt: string | null;
    })[]
  >`
    select t.id as token_id, t.last_used_at, t.read_only, t.oauth_scopes, c.first_party, t.client_id as oc, u.id as sub, u.tenant_id as tid, u.roles, u.name, u.email,
      u.account_id as acc, t.device_id, d.dpop_jkt
    from access_tokens t join users u on u.id = t.user_id left join oauth_clients c on c.id = t.client_id
      left join app_devices d on d.id = t.device_id
    where t.token_hash = ${hash} and t.scope = 'api' and t.revoked_at is null
      and (t.expires_at is null or t.expires_at > now()) and u.erased_at is null and u.suspended_at is null
      and (t.device_id is null or (d.revoked_at is null and d.dpop_jkt is not null))
  `;
  if (!row) return null;
  // Once the organisation's contract ended, personal and agent tokens stop; the learning
  // app of a person is no machine and goes on.
  if (!row.firstParty && (await contractEnded(sql, row.tid))) return null;
  // At most one write a minute per token.
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
    await sql`update access_tokens set last_used_at = now() where id = ${row.tokenId}`;
    if (row.deviceId) await sql`update app_devices set last_seen_at = now() where id = ${row.deviceId}`;
  }
  // An agent allowed fewer scopes than everything (ADR 0341) carries them; "mcp" or a personal token carry none.
  const scp = row.oauthScopes && !row.oauthScopes.includes("mcp") ? row.oauthScopes : null;
  // The membership's account too, as in a session token: limits "per person" count the person, not each of their tokens.
  return {
    sub: row.sub,
    tid: row.tid,
    roles: row.roles,
    name: row.name,
    email: row.email,
    cid: cellId,
    ...(row.acc ? { acc: row.acc } : {}),
    ...(row.readOnly ? { ro: true } : {}),
    ...(scp ? { scp } : {}),
    ...(row.firstParty ? { app: true as const } : {}),
    ...(row.oc ? { oc: row.oc } : {}),
    ...(row.dpopJkt ? { dpop: row.dpopJkt } : {}),
    ...(row.deviceId ? { dev: row.deviceId } : {}),
  };
}

/** An account access token's row, as resolveTokenHash reads it. */
interface AccountTokenRow {
  tokenId: string;
  lastUsedAt: Date | null;
  readOnly: boolean;
  oauthScopes: OAuthScope[] | null;
  firstParty: boolean | null;
  clientId: string | null;
  id: string;
  name: string;
  email: string;
  deviceId: string | null;
  dpopJkt: string | null;
}

/** A platform account's token: its use noted (at most once a minute), and the account session's claims. */
async function accountTokenClaims(sql: Sql, acc: AccountTokenRow, cellId: string): Promise<Claims> {
  if (!acc.lastUsedAt || Date.now() - acc.lastUsedAt.getTime() > 60_000) {
    await sql`update account_access_tokens set last_used_at = now() where id = ${acc.tokenId}`;
    if (acc.deviceId) await sql`update app_devices set last_seen_at = now() where id = ${acc.deviceId}`;
  }
  const ro = acc.readOnly;
  // A free learner's agent signed in with OAuth carries its scopes too (ADR 0342).
  const scp = acc.oauthScopes && !acc.oauthScopes.includes("mcp") ? acc.oauthScopes : null;
  return {
    sub: acc.id,
    acc: acc.id,
    tid: "",
    roles: [],
    name: acc.name,
    email: acc.email,
    cid: cellId,
    kind: "account",
    ...(ro ? { ro: true } : {}),
    ...(scp ? { scp } : {}),
    ...(acc.firstParty ? { app: true as const } : {}),
    ...(acc.clientId ? { oc: acc.clientId } : {}),
    ...(acc.dpopJkt ? { dpop: acc.dpopJkt } : {}),
    ...(acc.deviceId ? { dev: acc.deviceId } : {}),
  };
}

/** Who a Git token acts for (ADR 0188): a person of an organisation or a platform account. */
export type GitTokenOwner =
  | { kind: "user"; tenantId: string; userId: string; name: string; readOnly: boolean }
  | { kind: "account"; accountId: string; name: string; readOnly: boolean };

/** Resolves a Git token (scope "git") to its owner; API tokens, expired, revoked and erased owners' tokens to null. */
export async function resolveGitToken(sql: Sql, token: string): Promise<GitTokenOwner | null> {
  const hash = hashToken(token);
  const [acc] = await sql<{ tokenId: string; lastUsedAt: Date | null; readOnly: boolean; id: string; name: string }[]>`
    select t.id as token_id, t.last_used_at, t.read_only, a.id, a.name
    from account_access_tokens t join accounts a on a.id = t.account_id
    where t.token_hash = ${hash} and t.scope = 'git' and t.revoked_at is null and (t.expires_at is null or t.expires_at > now()) and a.tenant_id is null
  `;
  if (acc) {
    if (!acc.lastUsedAt || Date.now() - acc.lastUsedAt.getTime() > 60_000)
      await sql`update account_access_tokens set last_used_at = now() where id = ${acc.tokenId}`;
    return { kind: "account", accountId: acc.id, name: acc.name, readOnly: acc.readOnly };
  }
  const [row] = await sql<
    { tokenId: string; lastUsedAt: Date | null; readOnly: boolean; userId: string; tenantId: string; name: string }[]
  >`
    select t.id as token_id, t.last_used_at, t.read_only, u.id as user_id, u.tenant_id, u.name
    from access_tokens t join users u on u.id = t.user_id
    where t.token_hash = ${hash} and t.scope = 'git' and t.revoked_at is null
      and (t.expires_at is null or t.expires_at > now()) and u.erased_at is null and u.suspended_at is null
  `;
  if (!row) return null;
  if (await contractEnded(sql, row.tenantId)) return null;
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000)
    await sql`update access_tokens set last_used_at = now() where id = ${row.tokenId}`;
  return { kind: "user", tenantId: row.tenantId, userId: row.userId, name: row.name, readOnly: row.readOnly };
}

/** Revokes every token of a platform account (sign out everywhere). */
export async function revokeAccountTokens(sql: Sql, accountId: string): Promise<void> {
  await sql`update account_access_tokens set revoked_at = now() where account_id = ${accountId} and revoked_at is null`;
  // Connected agents too: they could otherwise get new access tokens.
  await sql`update oauth_refresh_tokens set revoked_at = now() where account_id = ${accountId} and revoked_at is null`;
  // The learning app's paired devices end with their tokens (ADR 0363).
  await sql`update app_devices set revoked_at = now() where account_id = ${accountId} and revoked_at is null`;
}

/** Revokes every token of a person (sign out everywhere). */
export async function revokeAllTokens(tx: Tx, userId: string): Promise<number> {
  await tx`update app_devices set revoked_at = now() where user_id = ${userId} and revoked_at is null`;
  const rows = await tx`update access_tokens set revoked_at = now() where user_id = ${userId} and revoked_at is null`;
  // Connected agents too: they could otherwise get new access tokens.
  await tx`update oauth_refresh_tokens set revoked_at = now() where user_id = ${userId} and revoked_at is null`;
  return rows.count;
}

/**
 * Who makes no new token here: a guest of an LMS, and (ADR 0503, owner 01.12.2026) a member whose
 * organisation has switched AI agents off, for a token an agent would use; Git tokens are no agents.
 */
async function refuseNewToken(sql: Sql, user: Claims, scope: AccessTokenScope): Promise<void> {
  await refuseLmsGuest(sql, user, "create an access token");
  if (scope === "api") await refuseAgentsOff(sql, user, "token");
}

/** Registers the routes for a person's own tokens and administrators' view of the organisation's tokens. */
export async function accessTokenRoutes(app: FastifyInstance, deps: TokenDeps) {
  const ctx = tokenContext(app, deps);
  registerOwnTokenList(app, ctx);
  registerTokenCreate(app, ctx);
  registerOwnTokenRevoke(app, ctx);
  registerAdminTokens(app, ctx);
}

/** What the access token routes need from the server. */
type TokenDeps = { sql: Sql; config: Config; redis: Redis; twoStep: TwoStep; passkeys: Passkeys };

/** The session guard, the MCP address and the owner helpers, built once per registration. */
function tokenContext(app: FastifyInstance, { sql, config, redis, twoStep, passkeys }: TokenDeps) {
  const authed = { preHandler: [app.authenticateAccount] };
  const mcpUrl = `${config.cell.apiUrl}/v1/mcp`;
  /** A platform account (no organisation) keeps its tokens apart from any organisation's. */
  const platformAccount = (user: Claims) => ((user.kind === "account" || !user.tid) && user.acc ? user.acc : null);
  const prefixOf = (secret: string) => secret.slice(0, PREFIX.length + config.cell.id.length + 5);
  return { sql, config, redis, twoStep, passkeys, authed, mcpUrl, platformAccount, prefixOf };
}

type TokenCtx = ReturnType<typeof tokenContext>;

/** The person's own tokens, and passkey options for confirming before one is made. */
function registerOwnTokenList(app: FastifyInstance, ctx: TokenCtx) {
  const { sql, passkeys, authed, mcpUrl, platformAccount } = ctx;
  app.get("/v1/me/tokens", authed, async (req) => {
    const account = platformAccount(req.user);
    if (account) {
      const rows = await sql<TokenRow[]>`
        select id, name, prefix, created_at, last_used_at, expires_at, read_only, scope from account_access_tokens
        where account_id = ${account} and client_id is null and revoked_at is null and (expires_at is null or expires_at > now())
        order by created_at desc
      `;
      return { tokens: rows.map(toView), mcpUrl };
    }
    const rows = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<TokenRow[]>`
      select id, name, prefix, created_at, last_used_at, expires_at, read_only, scope from access_tokens
      where user_id = ${req.user.sub} and client_id is null and revoked_at is null and (expires_at is null or expires_at > now())
      order by created_at desc
    `,
    );
    return { tokens: rows.map(toView), mcpUrl };
  });

  /** Options for confirming with one of the account's passkeys before a token is made. */
  app.post("/v1/me/tokens/passkey-options", authed, async (req) => {
    const account = await sessionAccount(sql, req.user);
    if (!account) throw new HttpError(409, "no_account", "this sign-in is managed by your learning platform");
    return passkeys.confirmOptions(account.id);
  });
}

/** Making a token: confirmed again, at most MAX_ACTIVE at a time. */
function registerTokenCreate(app: FastifyInstance, ctx: TokenCtx) {
  const { sql, config, redis, twoStep, passkeys, authed, mcpUrl, platformAccount, prefixOf } = ctx;
  app.post("/v1/me/tokens", authed, async (req, reply) => {
    const body = parseBody(CreateAccessTokenRequest, req.body);
    const user = req.user;
    // An open session alone makes no token (ADR 0371): a script on the page could carry one away.
    if (user.via) throw new HttpError(403, "forbidden", "access tokens can't make access tokens");
    await refuseNewToken(sql, user, body.scope);
    const iat = (user as Claims & { iat?: number }).iat;
    const owner = await sessionAccount(sql, user);
    if (owner) await confirmPerson({ redis, twoStep, passkeys }, owner, body, iat, "create an access token");
    else if (Date.now() / 1000 - (iat ?? 0) > RECENT_SIGN_IN_SECONDS)
      throw new HttpError(409, "sign_in_again", "sign in again (in the last ten minutes) to create an access token");
    const secret = newToken(config.cell.id);
    const expiresAt = body.expiresInDays ? new Date(Date.now() + body.expiresInDays * 86_400_000) : null;
    const account = platformAccount(user);
    if (account) {
      const readOnly = body.readOnly;
      const token = await sql.begin(async (tx) => {
        const [owner] = await tx<
          { tenantId: string | null }[]
        >`select tenant_id from accounts where id = ${account} for update`;
        // An organisation's account acts inside its organisation, with that organisation's tokens.
        if (!owner || owner.tenantId) throw new HttpError(403, "no_organisation", "switch to an organisation first");
        const [{ n }] = (await tx`
          select count(*)::int as n from account_access_tokens where account_id = ${account} and client_id is null and revoked_at is null and (expires_at is null or expires_at > now())
        `) as unknown as [{ n: number }];
        if (n >= MAX_ACTIVE)
          throw new HttpError(
            409,
            "too_many_tokens",
            `you can have at most ${MAX_ACTIVE} access tokens; revoke one first`,
          );
        const [row] = await tx<TokenRow[]>`
          insert into account_access_tokens (account_id, name, token_hash, prefix, expires_at, read_only, scope)
          values (${account}, ${body.name}, ${hashToken(secret)}, ${prefixOf(secret)}, ${expiresAt}, ${readOnly}, ${body.scope})
          returning id, name, prefix, created_at, last_used_at, expires_at, read_only, scope
        `;
        return toView(row!);
      });
      const created: CreatedAccessToken = { token, secret, mcpUrl };
      return reply.status(201).header("cache-control", "no-store").send(created);
    }
    const token = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [{ n }] = (await tx`
        select count(*)::int as n from access_tokens where user_id = ${user.sub} and client_id is null and revoked_at is null and (expires_at is null or expires_at > now())
      `) as unknown as [{ n: number }];
      if (n >= MAX_ACTIVE)
        throw new HttpError(
          409,
          "too_many_tokens",
          `you can have at most ${MAX_ACTIVE} access tokens; revoke one first`,
        );
      const [row] = await tx<TokenRow[]>`
        insert into access_tokens (tenant_id, user_id, name, token_hash, prefix, expires_at, read_only, scope)
        values (${user.tid}, ${user.sub}, ${body.name}, ${hashToken(secret)}, ${prefixOf(secret)}, ${expiresAt}, ${body.readOnly}, ${body.scope})
        returning id, name, prefix, created_at, last_used_at, expires_at, read_only, scope
      `;
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "access_token.created",
        target: `access_token:${row!.id}`,
        ...(body.readOnly || body.scope !== "api" ? { details: { readOnly: body.readOnly, scope: body.scope } } : {}),
      });
      return toView(row!);
    });
    const created: CreatedAccessToken = { token, secret, mcpUrl };
    return reply.status(201).header("cache-control", "no-store").send(created);
  });
}

/** Revoking one of the person's own tokens. */
function registerOwnTokenRevoke(app: FastifyInstance, ctx: TokenCtx) {
  const { sql, authed, platformAccount } = ctx;
  app.delete("/v1/me/tokens/:id", authed, async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const user = req.user;
    const account = platformAccount(user);
    if (account) {
      const rows =
        await sql`update account_access_tokens set revoked_at = now() where id = ${id} and account_id = ${account} and client_id is null and revoked_at is null`;
      if (rows.count === 0) throw notFound("access token");
      return { ok: true };
    }
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const rows =
        await tx`update access_tokens set revoked_at = now() where id = ${id} and user_id = ${user.sub} and revoked_at is null`;
      if (rows.count === 0) throw notFound("access token");
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "access_token.revoked",
        target: `access_token:${id}`,
      });
    });
    return { ok: true };
  });
}

/** Administrators: every active token in the organisation, and revoking any of them. */
function registerAdminTokens(app: FastifyInstance, ctx: TokenCtx) {
  const { sql, mcpUrl } = ctx;
  // ── Admins: every active token in the organisation, and revoking any of them ──

  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };

  app.get("/v1/admin/access-tokens", admins, async (req) => {
    const rows = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<(TokenRow & { ownerId: string; ownerName: string; ownerEmail: string; ownerRoles: Role[] })[]>`
      select t.id, t.name, t.prefix, t.created_at, t.last_used_at, t.expires_at, t.read_only, t.scope,
             u.id as owner_id, u.name as owner_name, u.email as owner_email, u.roles as owner_roles
      from access_tokens t join users u on u.id = t.user_id
      where t.client_id is null and t.revoked_at is null and (t.expires_at is null or t.expires_at > now()) and u.erased_at is null and u.suspended_at is null
      order by t.last_used_at desc nulls last, t.created_at desc
    `,
    );
    const tokens: OrganisationAccessTokenView[] = rows.map((r) => ({
      ...toView(r),
      owner: { id: r.ownerId, name: r.ownerName, email: r.ownerEmail, roles: r.ownerRoles },
    }));
    return { tokens, mcpUrl };
  });

  app.delete("/v1/admin/access-tokens/:id", admins, async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const rows = await tx`update access_tokens set revoked_at = now() where id = ${id} and revoked_at is null`;
      if (rows.count === 0) throw notFound("access token");
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "access_token.revoked",
        target: `access_token:${id}`,
        details: { byAdmin: true },
      });
    });
    return { ok: true };
  });
}
