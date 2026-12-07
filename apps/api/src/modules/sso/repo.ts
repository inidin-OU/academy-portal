import type { Role, SsoConnectionView, SsoDomainView, SsoProvider } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { certificateInfo, type SamlSettings } from "../../auth/saml.js";
import type { SsoAddresses } from "./addresses.js";

export const F_SECRET = "sso_connections.client_secret";
export const F_DIRECTORY = "sso_connections.directory_key";
export const GOOGLE_ISSUER = "https://accounts.google.com";
const MICROSOFT = /^https:\/\/login\.microsoftonline\.com\/([0-9a-f-]{36})\/v2\.0$/;

export const microsoftIssuer = (directoryId: string) => `https://login.microsoftonline.com/${directoryId}/v2.0`;
/** The Entra tenant of a Microsoft connection (its issuer carries it). */
export const directoryOf = (issuer: string) => MICROSOFT.exec(issuer)?.[1] ?? null;

export interface ConnectionRow {
  id: string;
  tenantId: string;
  provider: SsoProvider;
  name: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
  secretHint: string;
  secretExpiresAt: Date | null;
  expiryRemindedAt: Date | null;
  autoJoin: boolean;
  defaultRoles: Role[];
  enforce: boolean;
  active: boolean;
  testedAt: Date | null;
  /** After a move to new host names: when a test sign-in confirmed the new addresses (ADR 0501). */
  addressConfirmedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  revision: number;
  samlConfig: SamlSettings | null;
  /** Google: the service account key (sealed) and the Workspace administrator the directory is read as. */
  directoryKey: string | null;
  directoryAccount: string | null;
  directoryAdmin: string | null;
}

export interface DomainRow {
  id: string;
  tenantId: string;
  connectionId: string;
  domain: string;
  token: string;
  verifiedAt: Date | null;
}

export const txtName = (domain: string) => `_academy.${domain}`;
export const txtValue = (token: string) => `academy-verify=${token}`;

/** The secret's last characters, enough to tell secrets apart. */
export const secretHint = (secret: string) => (secret.length > 8 ? `…${secret.slice(-4)}` : "…");

/** Dates without a time come back from postgres as midnight UTC. */
const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** `addresses`: the ones the connection sends its identity provider now, and a move's new ones. */
export function toView(c: ConnectionRow, domains: DomainRow[], addresses: SsoAddresses): SsoConnectionView {
  const saml = addresses.saml(c);
  return {
    id: c.id,
    provider: c.provider,
    name: c.name,
    issuer: c.issuer,
    directoryId: c.provider === "microsoft" ? directoryOf(c.issuer) : null,
    clientId: c.clientId,
    secretHint: c.secretHint,
    secretExpiresAt: isoDate(c.secretExpiresAt),
    autoJoin: c.autoJoin,
    defaultRoles: c.defaultRoles,
    enforce: c.enforce,
    active: c.active,
    testedAt: c.testedAt?.toISOString() ?? null,
    directory:
      c.directoryKey && c.directoryAccount && c.directoryAdmin
        ? { serviceAccount: c.directoryAccount, admin: c.directoryAdmin }
        : null,
    ...(c.samlConfig
      ? {
          saml: {
            metadataUrl: saml.entityId,
            acsUrl: saml.acsUrl,
            entryPoint: c.samlConfig.entryPoint,
            emailAttribute: c.samlConfig.emailAttribute,
            nameAttribute: c.samlConfig.nameAttribute,
            signingCertificates: c.samlConfig.certificates.map(certificateInfo),
            spCertificateValidUntil: certificateInfo(c.samlConfig.spCertificate).validUntil,
            metadataValidUntil: c.samlConfig.metadataValidUntil,
          },
        }
      : {}),
    domains: domains.filter((d) => d.connectionId === c.id).map(toDomainView),
    move: addresses.moving(c),
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

const toDomainView = (d: DomainRow): SsoDomainView => ({
  domain: d.domain,
  verifiedAt: d.verifiedAt?.toISOString() ?? null,
  record: { name: txtName(d.domain), value: txtValue(d.token) },
});

export async function connectionViews(tx: Tx, addresses: SsoAddresses): Promise<SsoConnectionView[]> {
  const rows = await tx<ConnectionRow[]>`select * from sso_connections order by created_at`;
  const domains = await tx<DomainRow[]>`select * from sso_domains order by domain`;
  return rows.map((c) => toView(c, domains, addresses));
}

export async function connectionView(tx: Tx, id: string, addresses: SsoAddresses): Promise<SsoConnectionView | null> {
  const [row] = await tx<ConnectionRow[]>`select * from sso_connections where id = ${id}`;
  if (!row) return null;
  const domains = await tx<DomainRow[]>`select * from sso_domains where connection_id = ${id} order by domain`;
  return toView(row, domains, addresses);
}
