/**
 * The token endpoint: the rate limit and the client first, then one function per grant. The authorization code
 * and the device-pairing grant live here; token exchange and refresh have files of their own.
 */
import type { FastifyInstance, FastifyReply } from "fastify";
import { DEVICE_PAIRING_GRANT, DEVICE_PAIRING_SCOPES, TOKEN_EXCHANGE_GRANT, type OAuthScope } from "@academy/contracts";
import { DPOP_CHALLENGE } from "../../../auth/dpop.js";
import { limit } from "../../../auth/ratelimit.js";
import { createDevice, pollPairing, tellNewDevice } from "../pairing.js";
import { hashToken } from "../tokens.js";
import { oauthError, rowOwner, s256, type OwnerColumns } from "./common.js";
import type { OAuthContext, TokenRequest } from "./context.js";
import { tokenExchangeGrant } from "./token-exchange.js";
import { refreshTokenGrant } from "./token-refresh.js";

async function authorizationCodeGrant({ sql, issue }: OAuthContext, t: TokenRequest): Promise<FastifyReply> {
  const { reply, c, b } = t;
  if (c.firstParty)
    return oauthError(reply, 400, "unauthorized_client", "the learning app connects only by pairing a device");
  if (!b.code || !b.code_verifier || !b.redirect_uri)
    return oauthError(reply, 400, "invalid_request", "code, code_verifier and redirect_uri are required");
  // Owner connection: the code tells the organisation, or the platform account.
  const [code] = await sql<
    (OwnerColumns & { redirectUri: string; codeChallenge: string; scopes: OAuthScope[]; gone: boolean })[]
  >`
        update oauth_codes o set used_at = now()
        where o.code_hash = ${hashToken(b.code)} and o.client_id = ${c.id} and o.used_at is null and o.expires_at > now()
        returning o.tenant_id, o.user_id, o.account_id, o.redirect_uri, o.code_challenge, o.scopes,
          case when o.user_id is not null then not exists (select 1 from users u where u.id = o.user_id and u.erased_at is null)
               else not exists (select 1 from accounts a where a.id = o.account_id and a.tenant_id is null) end as gone
      `;
  if (!code || code.gone || code.redirectUri !== b.redirect_uri || s256(b.code_verifier) !== code.codeChallenge)
    return oauthError(reply, 400, "invalid_grant", "the code is invalid, expired or was already used");
  return reply.header("cache-control", "no-store").send(await issue(rowOwner(code), c.id, c.name, code.scopes));
}

async function devicePairingGrant(ctx: OAuthContext, t: TokenRequest): Promise<FastifyReply> {
  const { sql, redis, config, mailer, siteName, issue, tokenProof } = ctx;
  const { req, reply, c, b } = t;
  // Only the learning app pairs devices (ADR 0363), and only with the key that claimed the code.
  if (!c.firstParty || !b.claim_id)
    return oauthError(reply, 400, "invalid_request", "claim_id and the learning app's client_id are required");
  const jkt = await tokenProof(req);
  if (!jkt)
    return oauthError(
      reply.header("www-authenticate", DPOP_CHALLENGE),
      401,
      "invalid_dpop_proof",
      "a fresh DPoP proof of the device's key is required",
    );
  const poll = await pollPairing(redis, b.claim_id, jkt);
  if (poll.state !== "ready") {
    const [error, description] = (
      {
        pending: ["authorization_pending", "the person has not confirmed the pairing yet"],
        slow_down: ["slow_down", "ask less often"],
        denied: ["access_denied", "the pairing was refused or the number did not match"],
        expired: ["expired_token", "the pairing expired; start again"],
        invalid: ["invalid_grant", "unknown claim, or another key than the one that claimed the code"],
      } as const
    )[poll.state];
    return oauthError(reply, 400, error, description);
  }
  const scopes = DEVICE_PAIRING_SCOPES.filter((s) => c.scopes.includes(s));
  const deviceId = await createDevice(sql, poll.owner, c.id, poll.jkt, poll.device);
  const tokens = await issue(poll.owner, c.id, c.name, scopes, deviceId);
  void tellNewDevice({ sql, mailer, webUrl: config.webUrl, siteName, log: req.log }, poll.owner, poll.device);
  return reply.header("cache-control", "no-store").send(tokens);
}

/**
 * POST /v1/oauth/token. Every request is limited per address and needs a known client before its grant is
 * looked at; each grant answers on its own, an unknown one gets unsupported_grant_type.
 */
export function registerToken(app: FastifyInstance, ctx: OAuthContext) {
  const { redis, client } = ctx;
  app.post("/v1/oauth/token", async (req, reply) => {
    await limit(redis, `oauth-token:${req.ip}`, 120, 60);
    const b = (req.body ?? {}) as Record<string, string | undefined>;
    const c = b.client_id ? await client(b.client_id) : undefined;
    if (!c) return oauthError(reply, 401, "invalid_client", "unknown client");
    const t: TokenRequest = { req, reply, c, b };

    if (b.grant_type === "authorization_code") return authorizationCodeGrant(ctx, t);
    if (b.grant_type === DEVICE_PAIRING_GRANT) return devicePairingGrant(ctx, t);
    if (b.grant_type === TOKEN_EXCHANGE_GRANT) return tokenExchangeGrant(ctx, t);
    if (b.grant_type === "refresh_token") return refreshTokenGrant(ctx, t);

    return oauthError(
      reply,
      400,
      "unsupported_grant_type",
      "use authorization_code, refresh_token, the device-pairing grant or token exchange",
    );
  });
}
