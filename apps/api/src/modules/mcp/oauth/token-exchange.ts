/**
 * The token-exchange grant (ADR 0381): a free learner's paired device gets a token for one of their
 * organisations. Its own file because it checks the subject token, the key and the organisation's sign-in rule.
 */
import type { FastifyReply } from "fastify";
import { ACCESS_TOKEN_TYPE, type OAuthScope } from "@academy/contracts";
import { companyOnly, enterable, loadAccount, mayEnter } from "../../../auth/accounts.js";
import { DPOP_CHALLENGE } from "../../../auth/dpop.js";
import { loadSettings } from "../../../auth/platform.js";
import { withTenant } from "../../../db/client.js";
import { hashToken, newToken } from "../tokens.js";
import { ACCESS_SECONDS, oauthError, scopeString } from "./common.js";
import type { OAuthContext, TokenRequest } from "./context.js";

/** Answers a token-exchange request (grant type token-exchange). */
export async function tokenExchangeGrant(ctx: OAuthContext, t: TokenRequest): Promise<FastifyReply> {
  const { sql, config, tokenProof } = ctx;
  const { req, reply, c, b } = t;
  // A free learner's paired device enters one of their organisations (ADR 0381): the learning app only,
  // its account token as the subject, the same key's proof, an organisation the account may enter.
  if (!c.firstParty || !b.subject_token || b.subject_token_type !== ACCESS_TOKEN_TYPE || !b.audience)
    return oauthError(
      reply,
      400,
      "invalid_request",
      "subject_token, subject_token_type (access token), audience (the organisation) and the learning app's client_id are required",
    );
  const jkt = await tokenProof(req);
  if (!jkt)
    return oauthError(
      reply.header("www-authenticate", DPOP_CHALLENGE),
      401,
      "invalid_dpop_proof",
      "a fresh DPoP proof of the device's key is required",
    );
  const [subject] = await sql<
    { accountId: string; scopes: OAuthScope[]; deviceId: string; dpopJkt: string; expiresAt: Date }[]
  >`
        select t.account_id, t.oauth_scopes as scopes, t.device_id, d.dpop_jkt, t.expires_at
        from account_access_tokens t join app_devices d on d.id = t.device_id join accounts a on a.id = t.account_id
        where t.token_hash = ${hashToken(b.subject_token)} and t.client_id = ${c.id} and t.scope = 'api' and t.revoked_at is null
          and t.expires_at > now() and d.revoked_at is null and a.tenant_id is null
      `;
  if (!subject || subject.dpopJkt !== jkt)
    return oauthError(
      reply,
      400,
      "invalid_grant",
      "the subject token is invalid, expired, not a paired device's, or the proof is another key's",
    );
  const account = await loadAccount(sql, subject.accountId);
  const membership = account ? (await enterable(sql, account)).find((m) => m.tenantSlug === b.audience) : undefined;
  if (!account || !membership)
    return oauthError(reply, 400, "invalid_target", "not an organisation this account learns in");
  const locked = await companyOnly(sql, account.email, (await loadSettings(sql, config.allowSignup)).orgSignIn);
  // An organisation that signs its people in through the company account: pair from inside it instead.
  if (!mayEnter(membership, locked))
    return oauthError(
      reply,
      400,
      "invalid_target",
      "this organisation signs you in with your company account: pair the device from inside it",
    );
  const access = newToken(config.cell.id);
  const prefix = access.slice(0, 5 + config.cell.id.length + 5);
  const seconds = Math.max(1, Math.min(ACCESS_SECONDS, Math.floor((subject.expiresAt.getTime() - Date.now()) / 1000)));
  await withTenant(sql, { tenantId: membership.tenantId }, async (tx) => {
    await tx`
          insert into access_tokens (tenant_id, user_id, name, token_hash, prefix, expires_at, client_id, oauth_scopes, device_id)
          values (${membership.tenantId}, ${membership.id}, ${c.name}, ${hashToken(access)}, ${prefix},
                  now() + make_interval(secs => ${seconds}), ${c.id}, ${[...subject.scopes]}, ${subject.deviceId})
        `;
    // Exchanged tokens of this membership and client that ran out are of no use any more.
    await tx`delete from access_tokens where user_id = ${membership.id} and client_id = ${c.id} and expires_at < now() - interval '1 day'`;
  });
  return reply.header("cache-control", "no-store").send({
    access_token: access,
    issued_token_type: ACCESS_TOKEN_TYPE,
    token_type: "DPoP",
    expires_in: seconds,
    scope: scopeString(subject.scopes),
    organisation: { slug: membership.tenantSlug, name: membership.tenantName },
  });
}
