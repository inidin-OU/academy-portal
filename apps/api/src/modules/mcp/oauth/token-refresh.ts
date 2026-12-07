/**
 * The refresh-token grant: refresh tokens rotate, a second use ends the connection, a paired device's needs a
 * proof of its key, and a refresh may only keep or narrow the scopes. Its own file for those checks.
 */
import type { FastifyReply } from "fastify";
import { parseOAuthScopes, type OAuthScope } from "@academy/contracts";
import { DPOP_CHALLENGE } from "../../../auth/dpop.js";
import { revokeDevice } from "../pairing.js";
import { hashToken } from "../tokens.js";
import { oauthError, rowOwner, type OwnerColumns } from "./common.js";
import type { OAuthContext, TokenRequest } from "./context.js";

/** Answers a refresh request: rotates the refresh token, ends what a reused one belonged to. */
export async function refreshTokenGrant(ctx: OAuthContext, t: TokenRequest): Promise<FastifyReply> {
  const { sql, issue, disconnect, tokenProof } = ctx;
  const { req, reply, c, b } = t;
  if (!b.refresh_token) return oauthError(reply, 400, "invalid_request", "refresh_token is required");
  const [row] = await sql<
    (OwnerColumns & {
      id: string;
      scopes: OAuthScope[];
      replacedAt: Date | null;
      revokedAt: Date | null;
      expired: boolean;
      gone: boolean;
      deviceId: string | null;
      dpopJkt: string | null;
      deviceRevoked: boolean;
    })[]
  >`
        select r.id, r.tenant_id, r.user_id, r.account_id, r.scopes, r.replaced_at, r.revoked_at, r.expires_at < now() as expired,
          r.device_id, d.dpop_jkt, d.revoked_at is not null as device_revoked,
          -- A suspended membership or account gets no new tokens either.
          -- An account being deleted gets no new tokens either.
          case when r.user_id is not null then not exists (select 1 from users u where u.id = r.user_id and u.erased_at is null and u.suspended_at is null
                   and not exists (select 1 from accounts a where a.id = u.account_id and a.deletion_requested_at is not null))
                 or exists (select 1 from users u join account_moderation m on m.account_id = u.account_id where u.id = r.user_id
                            and m.kind = 'suspended' and m.lifted_at is null and (m.until is null or m.until > now()))
               else not exists (select 1 from accounts a where a.id = r.account_id and a.tenant_id is null and a.deletion_requested_at is null)
                 or exists (select 1 from account_moderation m where m.account_id = r.account_id and m.kind = 'suspended'
                            and m.lifted_at is null and (m.until is null or m.until > now())) end as gone
        from oauth_refresh_tokens r left join app_devices d on d.id = r.device_id
        where r.token_hash = ${hashToken(b.refresh_token)} and r.client_id = ${c.id}
      `;
  if (!row || row.revokedAt || row.expired || row.gone || row.deviceRevoked)
    return oauthError(reply, 400, "invalid_grant", "the refresh token is invalid or expired");
  // The learning app's tokens always name a paired device (ADR 0387).
  if (c.firstParty && !row.deviceId)
    return oauthError(reply, 400, "invalid_grant", "the learning app connects only by pairing a device");
  // A paired device's refresh token works only with a proof of its key (ADR 0363). A missing or bad
  // proof (a clock off, say) is the device's to fix: 401 invalid_dpop_proof, it tries again. Another
  // key's proof is invalid_grant. Either way the device stays connected: whoever sent it lacks the key.
  if (row.deviceId) {
    const jkt = await tokenProof(req);
    if (!jkt)
      return oauthError(
        reply.header("www-authenticate", DPOP_CHALLENGE),
        401,
        "invalid_dpop_proof",
        "a fresh DPoP proof of the device's key is required",
      );
    if (jkt !== row.dpopJkt)
      return oauthError(reply, 400, "invalid_grant", "the proof is signed by another key than the device's");
  }
  if (row.replacedAt) {
    // Used twice: someone else may hold it. End the connection (for a device: that device only); the person signs in again.
    if (row.deviceId) await revokeDevice(sql, rowOwner(row), row.deviceId);
    else await disconnect(rowOwner(row), c.id);
    return oauthError(reply, 400, "invalid_grant", "the refresh token was already used");
  }
  // A refresh may ask for less than was allowed (RFC 6749 §6), never for more.
  const asked = parseOAuthScopes(b.scope);
  if (!row.scopes.includes("mcp") && asked.some((s) => !row.scopes.includes(s)))
    return oauthError(reply, 400, "invalid_scope", "a refresh can only keep or narrow the scopes the person allowed");
  const scopes = asked.length ? asked : row.scopes;
  const [claimed] = await sql<
    { id: string }[]
  >`update oauth_refresh_tokens set replaced_at = now() where id = ${row.id} and replaced_at is null returning id`;
  if (!claimed) return oauthError(reply, 400, "invalid_grant", "the refresh token was already used");
  return reply.header("cache-control", "no-store").send(await issue(rowOwner(row), c.id, c.name, scopes, row.deviceId));
}
