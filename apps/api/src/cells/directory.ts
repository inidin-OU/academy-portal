import type { Sql } from "../db/client.js";

export interface CellInfo {
  id: string;
  region: string;
  /** Public base URL of the cell's API. */
  apiUrl: string;
}

export interface DirectoryEntry {
  tenantId: string;
  slug: string;
  cellId: string;
  region: string;
}

/**
 * The global control plane (HLD §20): the only cross-cell state is which cell
 * (and therefore which region) each tenant lives in. Each cell holds its
 * tenants' data in its own database; this directory may live in a separate
 * control database (CONTROL_DATABASE_URL) shared by all cells.
 */
export class CellDirectory {
  readonly self: CellInfo;
  private readonly cells: CellInfo[];

  constructor(
    private readonly control: Sql,
    self: CellInfo,
    others: CellInfo[],
  ) {
    this.self = self;
    this.cells = [self, ...others.filter((c) => c.id !== self.id)];
  }

  async ensureSchema(): Promise<void> {
    await this.control`
      create table if not exists tenant_directory (
        tenant_id   uuid primary key,
        slug        text not null unique,
        cell_id     text not null,
        region      text not null,
        created_at  timestamptz not null default now()
      )
    `;
  }

  get regions(): string[] {
    return [...new Set(this.cells.map((c) => c.region))];
  }

  cell(id: string): CellInfo | undefined {
    return this.cells.find((c) => c.id === id);
  }

  isLocal(cellId: string | undefined | null): boolean {
    return !cellId || cellId === this.self.id;
  }

  /** Where a new tenant in `region` should live: this cell when it serves the region, else the region's first cell. */
  place(region: string): CellInfo | undefined {
    if (this.self.region === region) return this.self;
    return this.cells.find((c) => c.region === region);
  }

  async lookupSlug(slug: string): Promise<DirectoryEntry | undefined> {
    const [row] = await this.control<
      DirectoryEntry[]
    >`select tenant_id, slug, cell_id, region from tenant_directory where slug = ${slug}`;
    return row;
  }

  /** Claims a slug globally; false when another tenant (in any cell) has it. */
  async register(entry: DirectoryEntry): Promise<boolean> {
    const rows = await this.control`
      insert into tenant_directory (tenant_id, slug, cell_id, region)
      values (${entry.tenantId}, ${entry.slug}, ${entry.cellId}, ${entry.region})
      on conflict (slug) do nothing
    `;
    return rows.count === 1;
  }

  async unregister(tenantId: string): Promise<void> {
    await this.control`delete from tenant_directory where tenant_id = ${tenantId}`;
  }
}

/** Body of a 421 Misdirected Request: where the caller should go instead. */
export const misdirected = (cell: CellInfo) => ({
  error: "wrong_cell",
  message: `this organisation is served by cell ${cell.id} (${cell.region})`,
  cell,
});
