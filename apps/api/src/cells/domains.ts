/** Cross-cell ownership of email domains proven for company sign-in. */
import { HttpError } from "../errors.js";
import { inTenantTransaction, withTenant, type Sql, type Tx } from "../db/client.js";

/** The cell, organisation and connection that proved an email domain. */
export interface DomainEntry {
  domain: string;
  tenantId: string;
  connectionId: string;
  cellId: string;
}

/**
 * Which organisation (and cell) signs in the people of a proven email domain with its own
 * company sign-in. Part of the control plane like the tenant directory, so a domain is proven
 * once across all cells and an email finds its organisation from any cell.
 */
export class DomainDirectory {
  constructor(private readonly control: Sql) {}

  async ensureSchema(): Promise<void> {
    await this.control`
      create table if not exists sso_domain_directory (
        domain         text primary key,
        tenant_id      uuid not null,
        connection_id  uuid not null,
        cell_id        text not null,
        created_at     timestamptz not null default now()
      )
    `;
  }

  /** Reserves a domain or confirms the original connection still owns it. */
  private async reserve(sql: Sql | Tx, entry: DomainEntry) {
    const claimed = await sql`
      insert into sso_domain_directory (domain, tenant_id, connection_id, cell_id)
      values (${entry.domain}, ${entry.tenantId}, ${entry.connectionId}, ${entry.cellId})
      on conflict (domain) do update set cell_id = excluded.cell_id
        where sso_domain_directory.tenant_id = excluded.tenant_id
        and sso_domain_directory.connection_id = excluded.connection_id
    `;
    if (!claimed.count) throw domainTaken();
  }

  /** Stores an exclusive claim and its proof together when the directory shares the cell's database. */
  async withClaim<T>(entry: DomainEntry, cell: Sql, prove: (tx: Tx) => Promise<T>): Promise<T> {
    const scope = { tenantId: entry.tenantId };
    if (cell === this.control) {
      return cell.begin(async (tx) => {
        await this.reserve(tx, entry);
        return inTenantTransaction(tx, scope, prove);
      }) as Promise<T>;
    }
    // With two databases, commit the reservation after the proof and audit succeed but before they become visible.
    let reserving = false;
    try {
      return await withTenant(cell, scope, async (tx) => {
        const result = await prove(tx);
        reserving = true;
        await this.reserve(this.control, entry);
        return result;
      });
    } catch (error) {
      // The cell commit or the reservation response may have been lost. Serialize with a retry before compensating.
      if (reserving) await this.releaseIfUnproven(cell, entry);
      throw error;
    }
  }

  private async releaseIfUnproven(cell: Sql, entry: DomainEntry) {
    await withTenant(cell, { tenantId: entry.tenantId }, async (tx) => {
      await tx`select id from sso_connections where id = ${entry.connectionId} for update`;
      const [proof] = await tx`select 1 from sso_domains where connection_id = ${entry.connectionId}
        and domain = ${entry.domain} and verified_at is not null`;
      if (!proof) await this.release(entry.domain, entry.tenantId, entry.connectionId);
    });
  }

  /** Releases a claim only while it belongs to the connection being removed or reset. */
  async release(domain: string, tenantId: string, connectionId: string): Promise<void> {
    await this.control`delete from sso_domain_directory where domain = ${domain} and tenant_id = ${tenantId}
      and connection_id = ${connectionId}`;
  }

  async find(domain: string): Promise<DomainEntry | undefined> {
    const [row] = await this.control<DomainEntry[]>`
      select domain, tenant_id, connection_id, cell_id from sso_domain_directory where domain = ${domain.toLowerCase()}
    `;
    return row;
  }
}

/** Another connection owns the domain, in this organisation or another one. */
export const domainTaken = () =>
  new HttpError(409, "domain_taken", "another sign-in connection already uses this domain");
