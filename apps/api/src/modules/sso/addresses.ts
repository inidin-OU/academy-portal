import type { SsoAddressMove } from "@academy/contracts";
import { samlUrls } from "../../auth/saml.js";
import { audit } from "../../compliance/audit.js";
import type { Tx } from "../../db/client.js";
import { beforeMove, type HostMove } from "../../config-host-move.js";
import type { ConnectionRow } from "./repo.js";

type Settings = { cell: { apiUrl: string }; hostMove: HostMove | null };
type Row = Pick<ConnectionRow, "id" | "provider" | "clientId" | "createdAt" | "addressConfirmedAt">;
export interface SamlAddresses {
  entityId: string;
  acsUrl: string;
}

/**
 * The addresses a company sign-in gives its identity provider (ADR 0501): the redirect URI (OpenID
 * Connect) or the service provider's entity ID and reply URL (SAML). They are the API's. After the
 * installation moved to new host names, a connection made before the move keeps its old addresses,
 * the ones its identity provider knows, until an administrator confirmed the new ones with a test
 * sign-in, or until the transition ends (three months after the move). The old host passes the
 * provider's answer on to the new one with its query or body, so the sign-in lands here either way.
 */
export function ssoAddresses(config: Settings) {
  const api = config.cell.apiUrl.replace(/\/+$/, "");
  const redirectUri = `${api}/v1/auth/sso/callback`;
  /** Whether the connection still sends its old addresses. */
  const onOld = (c: Row, now = new Date()) => !c.addressConfirmedAt && beforeMove(config.hostMove, c.createdAt, now);
  /** Where the connection's sign-in starts and its answers land: the old API host while on the old addresses. */
  const base = (c: Row, next = false) => (!next && onOld(c) ? config.hostMove!.legacyApiUrl : api);
  /** The redirect URI to send; `next`: the new one, for the administrator's test of it. */
  const oidc = (c: Row, next = false) => `${base(c, next)}/v1/auth/sso/callback`;
  // A SAML connection stores the entity ID it was made with: the identity provider knows it so.
  const saml = (c: Row, next = false): SamlAddresses =>
    !next && onOld(c)
      ? { entityId: c.clientId, acsUrl: c.clientId.replace(/\/metadata$/, "/acs") }
      : samlUrls(api, c.id);
  const moving = (c: Row): SsoAddressMove | null => {
    if (!onOld(c)) return null;
    const until = config.hostMove!.transitionEnds.toISOString();
    if (c.provider !== "saml") return { until, redirectUri: { current: oidc(c), next: oidc(c, true) } };
    const [now, then] = [saml(c), saml(c, true)];
    return {
      until,
      entityId: { current: now.entityId, next: then.entityId },
      acsUrl: { current: now.acsUrl, next: then.acsUrl },
    };
  };
  return { redirectUri, onOld, base, oidc, saml, moving, newSaml: (id: string) => samlUrls(api, id) };
}

/**
 * An administrator's test sign-in worked: noted on the connection. A test of the new addresses after a
 * move (`moved`) switches the connection to them, a SAML connection's stored entity ID too.
 */
export async function markTested(
  tx: Tx,
  c: { id: string; tenantId: string },
  actorId: string | null,
  moved?: { entityId?: string } | false,
): Promise<void> {
  await tx`update sso_connections set tested_at = now(),
    address_confirmed_at = case when ${!!moved} then now() else address_confirmed_at end,
    client_id = coalesce(${(moved && moved.entityId) || null}, client_id)
    where id = ${c.id}`;
  await audit(tx, {
    tenantId: c.tenantId,
    actorId,
    action: "sso.connection_tested",
    target: `sso:${c.id}`,
    ...(moved ? { details: { address: "new" } } : {}),
  });
}

export type SsoAddresses = ReturnType<typeof ssoAddresses>;
