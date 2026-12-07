/**
 * The database side of a connection with an agent or a paired device: issuing its tokens and ending it.
 * Shared by the token endpoint, revocation and "My connected agents".
 */
import { randomBytes } from "node:crypto";
import type { OAuthScope } from "@academy/contracts";
import type { Config } from "../../../config.js";
import { withTenant, type Sql } from "../../../db/client.js";
import { DEVICE_REFRESH_DAYS, type Owner } from "../pairing.js";
import { hashToken, newToken } from "../tokens.js";
import { ACCESS_SECONDS, b64url, REFRESH_DAYS, scopeString } from "./common.js";

/** The issuer of fresh tokens, bound to the database and the cell once per registration. */
export function tokenIssuer(sql: Sql, config: Config) {
  /**
   * A fresh access token and refresh token for a connection with an agent, or for one paired device of
   * the learning app (ADR 0363): then both name the device, are bound to its key (token type DPoP), and
   * the refresh token lives as long as a device stays connected without contact.
   */
  return async function issue(
    owner: Owner,
    clientId: string,
    clientName: string,
    scopes: readonly OAuthScope[],
    deviceId: string | null = null,
  ) {
    const access = newToken(config.cell.id);
    const refresh = `acr_${b64url(randomBytes(32))}`;
    const prefix = access.slice(0, 5 + config.cell.id.length + 5);
    const refreshDays = deviceId ? DEVICE_REFRESH_DAYS : REFRESH_DAYS;
    if (owner.kind === "account") {
      await sql.begin(async (tx) => {
        await tx`
          insert into account_access_tokens (account_id, name, token_hash, prefix, expires_at, client_id, oauth_scopes, device_id)
          values (${owner.accountId}, ${clientName}, ${hashToken(access)}, ${prefix}, now() + make_interval(secs => ${ACCESS_SECONDS}), ${clientId}, ${[...scopes]}, ${deviceId})
        `;
        await tx`
          insert into oauth_refresh_tokens (token_hash, account_id, client_id, expires_at, scopes, device_id)
          values (${hashToken(refresh)}, ${owner.accountId}, ${clientId}, now() + make_interval(days => ${refreshDays}), ${[...scopes]}, ${deviceId})
        `;
        await tx`delete from account_access_tokens where account_id = ${owner.accountId} and client_id = ${clientId} and expires_at < now() - interval '1 day'`;
      });
    } else {
      await withTenant(sql, { tenantId: owner.tenantId }, async (tx) => {
        await tx`
          insert into access_tokens (tenant_id, user_id, name, token_hash, prefix, expires_at, client_id, oauth_scopes, device_id)
          values (${owner.tenantId}, ${owner.userId}, ${clientName}, ${hashToken(access)}, ${prefix},
                  now() + make_interval(secs => ${ACCESS_SECONDS}), ${clientId}, ${[...scopes]}, ${deviceId})
        `;
        await tx`
          insert into oauth_refresh_tokens (token_hash, tenant_id, user_id, client_id, expires_at, scopes, device_id)
          values (${hashToken(refresh)}, ${owner.tenantId}, ${owner.userId}, ${clientId}, now() + make_interval(days => ${refreshDays}), ${[...scopes]}, ${deviceId})
        `;
        // Expired access tokens of this connection are of no use any more.
        await tx`delete from access_tokens where user_id = ${owner.userId} and client_id = ${clientId} and expires_at < now() - interval '1 day'`;
      });
    }
    return {
      access_token: access,
      token_type: deviceId ? "DPoP" : "Bearer",
      expires_in: ACCESS_SECONDS,
      refresh_token: refresh,
      scope: scopeString(scopes),
      ...(deviceId ? { device_id: deviceId } : {}),
    };
  };
}

/** The ending of connections, bound to the database once per registration. */
export function disconnector(sql: Sql) {
  /** Ends a connection with an agent: its access and refresh tokens, and for the learning app every paired device. */
  return async function disconnect(owner: Owner, clientId: string) {
    if (owner.kind === "account") {
      await sql.begin(async (tx) => {
        await tx`update app_devices set revoked_at = now() where account_id = ${owner.accountId} and client_id = ${clientId} and revoked_at is null`;
        await tx`update account_access_tokens set revoked_at = now() where account_id = ${owner.accountId} and client_id = ${clientId} and revoked_at is null`;
        await tx`update oauth_refresh_tokens set revoked_at = now() where account_id = ${owner.accountId} and client_id = ${clientId} and revoked_at is null`;
      });
      return;
    }
    await withTenant(sql, { tenantId: owner.tenantId }, async (tx) => {
      await tx`update app_devices set revoked_at = now() where user_id = ${owner.userId} and client_id = ${clientId} and revoked_at is null`;
      await tx`update access_tokens set revoked_at = now() where user_id = ${owner.userId} and client_id = ${clientId} and revoked_at is null`;
      await tx`update oauth_refresh_tokens set revoked_at = now() where user_id = ${owner.userId} and client_id = ${clientId} and revoked_at is null`;
    });
  };
}
