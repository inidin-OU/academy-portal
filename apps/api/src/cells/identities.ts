import { createHmac } from "node:crypto";
import type { Sql } from "../db/client.js";

export interface IdentityEntry {
  tenantId: string;
  userId: string;
  cellId: string;
}

/**
 * Global sign-in directory: which organisations (and cells) an email address
 * belongs to, so people sign in with just their email instead of an
 * organisation ID. Holds only a keyed hash of the email, never the address,
 * so no personal data leaves the person's region.
 */
export class IdentityDirectory {
  constructor(
    private readonly control: Sql,
    private readonly pepper: string,
  ) {}

  hash(email: string): string {
    return createHmac("sha256", this.pepper).update(email.trim().toLowerCase()).digest("hex");
  }

  async ensureSchema(): Promise<void> {
    await this.control`
      create table if not exists identity_directory (
        email_hash  text not null,
        tenant_id   uuid not null,
        user_id     uuid not null unique,
        cell_id     text not null,
        primary key (email_hash, tenant_id)
      )
    `;
  }

  async add(email: string, entry: IdentityEntry): Promise<void> {
    await this.control`
      insert into identity_directory (email_hash, tenant_id, user_id, cell_id)
      values (${this.hash(email)}, ${entry.tenantId}, ${entry.userId}, ${entry.cellId})
      on conflict (email_hash, tenant_id) do update set user_id = excluded.user_id, cell_id = excluded.cell_id
    `;
  }

  async removeUser(userId: string): Promise<void> {
    await this.control`delete from identity_directory where user_id = ${userId}`;
  }

  /** Atomic address replacement; a failed insert retains the previous directory entry. */
  async replace(email: string, entry: IdentityEntry): Promise<void> {
    await this.control.begin(async (tx) => {
      await tx`delete from identity_directory where user_id = ${entry.userId} and tenant_id = ${entry.tenantId}`;
      await tx`insert into identity_directory (email_hash,tenant_id,user_id,cell_id)
        values (${this.hash(email)},${entry.tenantId},${entry.userId},${entry.cellId})`;
    });
  }

  async removeTenant(tenantId: string): Promise<void> {
    await this.control`delete from identity_directory where tenant_id = ${tenantId}`;
  }

  async find(email: string): Promise<IdentityEntry[]> {
    return this.control<
      IdentityEntry[]
    >`select tenant_id, user_id, cell_id from identity_directory where email_hash = ${this.hash(email)}`;
  }

  /** Registers this cell's existing people (on startup, after upgrading to Phase 7). */
  async backfill(sql: Sql, cellId: string): Promise<number> {
    const rows = await sql<{ id: string; tenantId: string; email: string }[]>`
      select id, tenant_id, email from users where erased_at is null and email not like '%.invalid'
    `;
    const known = new Set(
      (await this.control<{ userId: string }[]>`select user_id from identity_directory where cell_id = ${cellId}`).map(
        (r) => r.userId,
      ),
    );
    let added = 0;
    for (const r of rows) {
      if (known.has(r.id)) continue;
      await this.add(r.email, { tenantId: r.tenantId, userId: r.id, cellId });
      added++;
    }
    return added;
  }
}
