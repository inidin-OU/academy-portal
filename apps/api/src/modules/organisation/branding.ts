import type { PortalBrand, PortalDomain } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import type { Config } from "../../config.js";
import type { PortalDirectory } from "../../cells/portals.js";
import { HttpError } from "../../errors.js";
export interface DomainRow {
  tenantId: string;
  hostname: string;
  proof: string;
  requested: boolean;
  status: PortalDomain["status"];
  verifiedAt: Date | null;
  checkedAt: Date | null;
  validUntil: Date | null;
  error: string | null;
}
export async function brandOf(tx: Tx, tenantId: string): Promise<PortalBrand> {
  const [r] = await tx<PortalBrand[]>`select t.id as tenant_id,t.slug,
    coalesce(b.title,t.name) as title, coalesce(b.enabled,false) as enabled,
    coalesce(b.primary_color,'#1a3865') as primary_color,b.accent_color,b.nav_color,b.header_color,
    coalesce(b.welcome,'') as welcome,coalesce(b.email_footer,'') as email_footer,coalesce(p.published,false) as published,
    '/v1/'||coalesce(b.portal_logo_key,p.logo_key) as logo_url,'/v1/'||b.portal_logo_key as portal_logo_url
    from tenants t left join portal_branding b on b.tenant_id=t.id left join organisation_profiles p on p.tenant_id=t.id
    where t.id=${tenantId}`;
  if (!r) throw new HttpError(404, "not_found", "organisation not found");
  return r;
}
export const publicBrand = (b: PortalBrand): PortalBrand => ({ ...b, emailFooter: "" });
export const domainView = (r: DomainRow | undefined, config: Config): PortalDomain | null =>
  r
    ? {
        hostname: r.hostname,
        status: r.status,
        requested: r.requested,
        verifiedAt: r.verifiedAt?.toISOString() ?? null,
        checkedAt: r.checkedAt?.toISOString() ?? null,
        validUntil: r.validUntil?.toISOString() ?? null,
        error: r.error,
        txtName: "_academy-portal." + r.hostname,
        txtValue: "academy-portal=" + r.proof,
        target: new URL(config.webUrl).hostname,
      }
    : null;
export function permittedHostname(host: string, config: Config) {
  const reserved = [
    config.webUrl,
    config.cell.apiUrl,
    ...config.cells.map((c) => c.apiUrl),
    config.scorm.contentUrl,
  ].filter(Boolean);
  return !reserved.some((u) => {
    const h = new URL(u!).hostname;
    return host === h || host.endsWith("." + h) || h.endsWith("." + host);
  });
}
export async function activePortal(sql: Sql, portals: PortalDirectory, hostname: string) {
  const claim = await portals.find(hostname);
  if (!claim) return null;
  const [d] = await sql<DomainRow[]>`select d.* from portal_domains d join tenants t on t.id=d.tenant_id
    where d.hostname=${hostname} and d.tenant_id=${claim.tenantId} and d.requested and d.status='ready' and d.valid_until>now()`;
  return d ?? null;
}
export async function portalBrand(sql: Sql, domain: DomainRow) {
  return withTenant(sql, { tenantId: domain.tenantId }, (tx) => brandOf(tx, domain.tenantId));
}
