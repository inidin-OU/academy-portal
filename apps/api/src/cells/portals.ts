/** Renewable claims connecting an organisation's portal hostname to its home cell. */
import { inTenantTransaction, withTenant, type Sql, type Tx } from "../db/client.js";
import { HttpError } from "../errors.js";

type DomainChange = { hostname: string; cellId?: string };
type DomainEdit<T> = { value: T; change?: DomainChange };

/** Globally exclusive, renewable domain claims. Never used as an authentication identity. */
export class PortalDirectory {
  constructor(private readonly sql: Sql) {}
  async ensureSchema() {
    await this.sql`create table if not exists portal_domain_directory (
      hostname text primary key, tenant_id uuid not null, cell_id text not null,
      valid_until timestamptz not null)`;
  }
  async claim(hostname: string, tenantId: string, cellId: string) {
    return this.reserve(this.sql, hostname, tenantId, cellId);
  }
  private async reserve(sql: Sql | Tx, hostname: string, tenantId: string, cellId: string) {
    const r = await sql`insert into portal_domain_directory(hostname,tenant_id,cell_id,valid_until)
      values(${hostname},${tenantId},${cellId},now()+interval '24 hours')
      on conflict(hostname) do update set tenant_id=excluded.tenant_id,cell_id=excluded.cell_id,valid_until=excluded.valid_until
      where portal_domain_directory.tenant_id=excluded.tenant_id or portal_domain_directory.valid_until < now()`;
    return r.count === 1;
  }
  /** Releases a reservation owned by this tenant. */
  async release(hostname: string, tenantId: string) {
    await this.updateClaim(this.sql, tenantId, { hostname });
  }
  private async updateClaim(tx: Sql | Tx, tenantId: string, change?: DomainChange) {
    if (!change) return;
    if (change.cellId === undefined) {
      await tx`delete from portal_domain_directory where hostname=${change.hostname} and tenant_id=${tenantId}`;
    } else if (!(await this.reserve(tx, change.hostname, tenantId, change.cellId))) {
      throw new HttpError(409, "portal_claimed", "another organisation has proven this hostname");
    }
  }

  /** Keep a claim change provisional until the cell has accepted its proof or removal and audit. */
  async edit<T>(cell: Sql, tenantId: string, apply: (tx: Tx) => Promise<DomainEdit<T>>): Promise<T> {
    if (cell === this.sql) {
      return cell.begin(async (tx) => {
        const { value, change } = await inTenantTransaction(tx, { tenantId }, apply);
        await tx`set local role none`;
        await this.updateClaim(tx, tenantId, change);
        return value;
      }) as Promise<T>;
    }
    let pending: DomainChange | undefined;
    try {
      return (await this.sql.begin((directory) =>
        withTenant(cell, { tenantId }, async (tx) => {
          const { value, change } = await apply(tx);
          await this.updateClaim(directory, tenantId, change);
          pending = change;
          return value;
        }),
      )) as T;
    } catch (error) {
      // If either commit's reply was lost, repair only the state the cell actually committed.
      if (pending) await this.reconcile(cell, tenantId, pending);
      throw error;
    }
  }

  private async reconcile(cell: Sql, tenantId: string, change: DomainChange) {
    // Take the pools in the same order as an edit. A second edit may already hold the only directory connection.
    await this.sql.begin((directory) =>
      withTenant(cell, { tenantId }, async (tx) => {
        await tx`select id from tenants where id = ${tenantId} for update`;
        const [proof] = await tx`select requested from portal_domains
          where tenant_id = ${tenantId} and hostname = ${change.hostname} for update`;
        if (change.cellId !== undefined ? proof?.requested : !proof)
          await this.updateClaim(directory, tenantId, change);
      }),
    );
  }

  async find(hostname: string) {
    const [r] = await this.sql<
      { tenantId: string; cellId: string }[]
    >`select tenant_id,cell_id from portal_domain_directory
      where hostname=${hostname} and valid_until>now()`;
    return r;
  }
}
