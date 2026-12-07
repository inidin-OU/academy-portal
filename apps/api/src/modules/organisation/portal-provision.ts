import type { Sql } from "../../db/client.js";
import type { Config } from "../../config.js";
import type { PortalDirectory } from "../../cells/portals.js";
import { PortalHostname } from "@academy/contracts";
import { isPrivateAddress } from "../../integrations/http.js";
import { permittedHostname, type DomainRow } from "./branding.js";
import { audit } from "../../compliance/audit.js";
export interface PortalDns {
  resolveTxt(host: string): Promise<string[][]>;
  addresses(host: string): Promise<string[]>;
}
export interface PortalEdge {
  provision(host: string, proof: string, addresses: string[]): Promise<void>;
  retain(hosts: string[]): Promise<void>;
}
/** DNS authority is checked anew on every run. A stopped worker expires access after 24h. */
export async function syncPortalDomains(
  sql: Sql,
  portals: PortalDirectory,
  config: Config,
  dns: PortalDns,
  edge: PortalEdge,
) {
  const rows = await sql<{ tenantId: string }[]>`select tenant_id from portal_domains where requested
    and (status<>'error' or checked_at<now()-interval '1 hour' or checked_at is null) order by checked_at nulls first`;
  const keep: string[] = [];
  for (const r of rows) {
    await sql.begin(async (tx) => {
      const [d] = await tx<DomainRow[]>`select d.* from portal_domains d join tenants t on t.id=d.tenant_id
        where d.tenant_id=${r.tenantId} and d.requested for update of d skip locked`;
      if (!d) return;
      let stage = "dns";
      try {
        if (!PortalHostname.safeParse(d.hostname).success || !permittedHostname(d.hostname, config))
          throw new Error("invalid domain");
        const proof = (await dns.resolveTxt("_academy-portal." + d.hostname)).map((r) => r.join(""));
        if (!proof.includes("academy-portal=" + d.proof)) throw new Error("proof missing");
        stage = "target";
        const target = await dns.addresses(new URL(config.webUrl).hostname);
        const addresses = await dns.addresses(d.hostname);
        if (!target.length || !addresses.length || addresses.some((a) => isPrivateAddress(a) || !target.includes(a)))
          throw new Error("wrong address");
        stage = "claimed";
        if (!(await portals.claim(d.hostname, d.tenantId, config.cell.id))) throw new Error("claimed elsewhere");
        stage = "https";
        await edge.provision(d.hostname, d.proof, addresses);
        await tx`update portal_domains set status='ready',error=null,checked_at=now(),valid_until=now()+interval '24 hours'
          where tenant_id=${d.tenantId}`;
        if (d.status !== "ready")
          await audit(tx, {
            tenantId: d.tenantId,
            actorId: null,
            action: "portal.domain_ready",
            details: { hostname: d.hostname },
          });
        keep.push(d.hostname);
      } catch {
        // Never retain a stale route after proof loss. A later run can recover automatically.
        await tx`update portal_domains set status='error',error=${stage},checked_at=now(),valid_until=null where tenant_id=${d.tenantId}`;
        if (d.status !== "error" || d.error !== stage)
          await audit(tx, {
            tenantId: d.tenantId,
            actorId: null,
            action: "portal.domain_unavailable",
            details: { hostname: d.hostname, stage },
          });
      }
    });
  }
  // Include rows another worker is checking. Never delete their config during a concurrent pass.
  const pending = await sql<
    { hostname: string }[]
  >`select hostname from portal_domains where requested and status='ready' and valid_until>now()`;
  await edge.retain([...new Set([...keep, ...pending.map((p) => p.hostname)])]);
  return { checked: rows.length, ready: keep.length };
}
