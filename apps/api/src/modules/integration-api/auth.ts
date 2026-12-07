import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { contractEnded, contractEndedMessage } from "../organisation/contract-end.js";
import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import { integrationScopes } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { resolveToken, tokenCell } from "../mcp/tokens.js";
import { twoFactorRequired } from "../../auth/plugin.js";
import type { Config } from "../../config.js";
import { documented } from "./openapi.js";

export const secretHash = (s: string) => createHash("sha256").update(s).digest("hex");
export const newSecret = () => randomBytes(32).toString("base64url");
export type IntegrationScope = (typeof integrationScopes)[number];
export interface IntegrationActor {
  tenantId: string;
  userId?: string;
  clientId?: string;
  requiredScope: IntegrationScope;
}
declare module "fastify" {
  interface FastifyRequest {
    integrationActor: IntegrationActor | null;
  }
}
export interface AuthDeps {
  sql: Sql;
  redis: Redis;
  config: Config;
}
/** Recheck current rights in the transaction that reads or changes integration data. */
export function withIntegrationTenant<T>(sql: Sql, actor: IntegrationActor, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withTenant(sql, actor, async (tx) => {
    if (actor.userId) {
      const [user] = await tx<
        { roles: string[] }[]
      >`select roles from users where id=${actor.userId} and erased_at is null and suspended_at is null and not external for share`;
      if (!user?.roles.some((r) => r === "global_admin" || r === "org_admin"))
        throw new HttpError(403, "forbidden", "organisation administrator required");
    } else {
      const [client] = await tx<
        { scopes: string[] }[]
      >`select scopes from machine_clients where id=${actor.clientId!} and revoked_at is null for share`;
      if (!client?.scopes.includes(actor.requiredScope))
        throw new HttpError(403, "insufficient_scope", "machine access changed");
    }
    return fn(tx);
  });
}
async function throttle(redis: Redis, key: string, max: number) {
  const n = (await redis.eval(
    "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",
    1,
    key,
  )) as number;
  if (n > max) throw new HttpError(429, "rate_limited", "try again in a minute");
}
export async function integrationActor(
  req: FastifyRequest,
  reply: FastifyReply,
  deps: AuthDeps,
  scope: IntegrationScope,
  allowMachine = true,
): Promise<IntegrationActor | null> {
  const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1] ?? "";
  if (token.startsWith("acm_")) {
    if (!allowMachine) throw new HttpError(403, "forbidden", "machine access cannot administer machine identities");
    const [client] = await deps.sql<
      { tenantId: string; clientId: string; scopes: string[]; currentScopes: string[] }[]
    >`
      select t.tenant_id,t.client_id,t.scopes,c.scopes as current_scopes from machine_tokens t
      join machine_clients c on c.id=t.client_id and c.tenant_id=t.tenant_id
      where t.token_hash=${secretHash(token)} and t.expires_at>now() and c.revoked_at is null
    `;
    if (!client) throw new HttpError(401, "invalid_token", "invalid or expired integration token");
    if (await contractEnded(deps.sql, client.tenantId))
      throw new HttpError(403, "contract_ended", contractEndedMessage);
    if (!client.scopes.includes(scope) || !client.currentScopes.includes(scope))
      throw new HttpError(403, "insufficient_scope", scope);
    await throttle(deps.redis, "machine-api:" + client.clientId, 300);
    return { tenantId: client.tenantId, clientId: client.clientId, requiredScope: scope };
  }
  if (tokenCell(token)) {
    const claims = await resolveToken(deps.sql, token, deps.config.cell.id);
    if (!claims) throw new HttpError(401, "unauthenticated", "invalid personal access token");
    if (claims.kind === "account")
      throw new HttpError(403, "forbidden", "integration routes need an organisation's token");
    // An agent allowed only some scopes (ADR 0341) never administers integrations.
    if (claims.scp)
      throw new HttpError(
        403,
        "insufficient_scope",
        "integration routes need a personal access token or an agent allowed everything (mcp)",
      );
    // A read-only token reads here too, as on every other route (auth/plugin.ts): these routes
    // resolve the token themselves and never pass the plugin's check.
    if (claims.ro && !["GET", "HEAD", "OPTIONS"].includes(req.method))
      throw new HttpError(403, "read_only", "this access token may only read");
    req.user = { ...claims, via: "access_token" };
  } else {
    await req.server.authenticate(req, reply);
    if (reply.sent) return null;
  }
  // Never rely on a stale JWT role when configuring data exports or machine credentials.
  return withTenant(deps.sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) => {
    const [person] = await tx<{ roles: string[] }[]>`select roles from users where id=${req.user.sub}
      and erased_at is null and suspended_at is null and not external`;
    if (!person?.roles.some((r) => r === "global_admin" || r === "org_admin"))
      throw new HttpError(403, "forbidden", "organisation administrator required");
    if (await req.server.adminPaused({ ...req.user, roles: ["org_admin"] })) throw twoFactorRequired();
    return { tenantId: req.user.tid, userId: req.user.sub, requiredScope: scope };
  });
}
export function actorAudit(actor: IntegrationActor) {
  return {
    tenantId: actor.tenantId,
    actorId: actor.userId ?? null,
    ...(actor.clientId ? { details: { machineClientId: actor.clientId } } : {}),
  };
}
export async function lockIntegration(tx: Tx, tenantId: string) {
  await tx`select pg_advisory_xact_lock(hashtext('integration-settings:'||${tenantId}))`;
}

export async function machineOAuthRoutes(app: FastifyInstance, deps: AuthDeps) {
  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("cache-control", "no-store").header("pragma", "no-cache");
    return payload;
  });
  app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_req, body, done) => {
    const fields = new URLSearchParams(String(body));
    if ([...new Set(fields.keys())].some((key) => fields.getAll(key).length !== 1))
      return done(new HttpError(400, "invalid_request", "duplicate OAuth field"));
    done(null, Object.fromEntries(fields));
  });
  const TokenRequest = z.object({
    grant_type: z.literal("client_credentials"),
    client_id: z.uuid().optional(),
    client_secret: z.string().max(300).optional(),
    scope: z.string().max(500).optional(),
  });
  const TokenResponse = z.object({
    access_token: z.string(),
    token_type: z.literal("Bearer"),
    expires_in: z.literal(900),
    scope: z.string(),
  });
  app.post(
    "/v1/integration-oauth/token",
    documented("Obtain a scoped machine token", {
      body: TokenRequest,
      response: TokenResponse,
      security: [],
      contentType: "application/x-www-form-urlencoded",
    }),
    async (req, reply) => {
      reply.header("cache-control", "no-store").header("pragma", "no-cache");
      await throttle(deps.redis, "machine-oauth:" + secretHash(req.ip), 30);
      const parsed = TokenRequest.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
      const body = parsed.data;
      let id = body.client_id,
        secret = body.client_secret;
      const auth = req.headers.authorization;
      if (auth) {
        if (!auth.startsWith("Basic ") || id || secret) return reply.code(400).send({ error: "invalid_request" });
        try {
          const raw = Buffer.from(auth.slice(6), "base64").toString("utf8"),
            colon = raw.indexOf(":");
          if (colon < 0) throw new Error();
          id = decodeURIComponent(raw.slice(0, colon).replace(/\+/g, " "));
          secret = decodeURIComponent(raw.slice(colon + 1).replace(/\+/g, " "));
        } catch {
          return reply.code(400).send({ error: "invalid_request" });
        }
      }
      const [client] =
        id && z.uuid().safeParse(id).success
          ? await deps.sql<{ id: string; tenantId: string; secretHash: string; scopes: string[] }[]>`
      select id,tenant_id,secret_hash,scopes from machine_clients where id=${id} and revoked_at is null
    `
          : [];
      const supplied = Buffer.from(secretHash(secret ?? ""));
      const expected = Buffer.from(client?.secretHash ?? secretHash("invalid-client"));
      if (!client || !secret || !timingSafeEqual(supplied, expected))
        return reply
          .header("www-authenticate", 'Basic realm="integrations"')
          .code(401)
          .send({ error: "invalid_client" });
      const scopes = body.scope === undefined ? client.scopes : [...new Set(body.scope.split(" ").filter(Boolean))];
      if (!scopes.length || scopes.some((s) => !client.scopes.includes(s)))
        return reply.code(400).send({ error: "invalid_scope" });
      const token = "acm_" + newSecret();
      await deps.sql.begin(async (tx) => {
        // Revocation and issuance serialize on the identity; no token slips through a revoke.
        const [current] =
          await tx`select id from machine_clients where id=${client.id} and revoked_at is null for update`;
        if (!current) throw new HttpError(401, "invalid_client", "client revoked");
        await tx`delete from machine_tokens where client_id=${client.id} and expires_at<now()`;
        await tx`insert into machine_tokens(token_hash,client_id,tenant_id,scopes,expires_at)
        values(${secretHash(token)},${client.id},${client.tenantId},${scopes},now()+interval '15 minutes')`;
        await tx`update machine_clients set last_used_at=now() where id=${client.id}`;
      });
      return { access_token: token, token_type: "Bearer", expires_in: 900, scope: scopes.join(" ") };
    },
  );
}
