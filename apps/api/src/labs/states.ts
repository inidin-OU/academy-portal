// Lab project states: a project's files saved encrypted in the store between sessions, and forgotten with it.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { Kms } from "../crypto/kms.js";
import type { Sql } from "../db/client.js";
import type { ObjectStore } from "../storage/store.js";
import { ignoreDeleteFailure } from "../logging/ignored.js";

/**
 * Saved states of lab projects (ADR 0187). Each archive gets a key of its own (AES-256-GCM),
 * wrapped by the platform's key service under the project's organisation; the archive lies in the
 * object store, the wrapped key in the database. Deleting the row is enough to make it unreadable.
 */

const prefixOf = (projectId: string) => `lab-states/${projectId}/`;
/** The key service's scope: the organisation, or the platform for a platform account's project. */
const scopeOf = (tenantId: string | null) => tenantId ?? "platform-accounts";

/** A lab project's saved states: archives encrypted with their own key, kept in the store, opened and forgotten. */
export class LabStates {
  constructor(private readonly deps: { sql: Sql; store: ObjectStore; kms: Kms }) {}

  /** Encrypts and stores an archive; returns what its row needs. */
  private async seal(project: { id: string; tenantId: string | null }, archive: Buffer) {
    const { store, kms } = this.deps;
    const key = randomBytes(32);
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const body = Buffer.concat([cipher.update(archive), cipher.final()]);
    const tag = cipher.getAuthTag();
    const wrapped = await kms.wrap(key, scopeOf(project.tenantId));
    const storageKey = `${prefixOf(project.id)}${randomBytes(12).toString("hex")}.bin`;
    await store.put(storageKey, body);
    return { storageKey, wrapped, iv, tag };
  }

  /** Keeps a milestone's state (ADR 0190); returns its id. */
  async saveMilestone(
    project: { id: string; tenantId: string | null },
    label: string,
    archive: Buffer,
  ): Promise<string> {
    const s = await this.seal(project, archive);
    const [row] = await this.deps.sql<{ id: string }[]>`
      insert into lab_project_states (tenant_id, project_id, kind, label, bytes, storage_key, wrapped_key, iv, tag)
      values (${project.tenantId}, ${project.id}, 'milestone', ${label}, ${archive.length}, ${s.storageKey}, ${s.wrapped}, ${s.iv}, ${s.tag}) returning id
    `;
    return row!.id;
  }

  /** A state by its id (a milestone's), or null. */
  async read(project: { id: string; tenantId: string | null }, stateId: string): Promise<Buffer | null> {
    const [row] = await this.deps.sql<{ storageKey: string; wrappedKey: Buffer; iv: Buffer; tag: Buffer }[]>`
      select storage_key, wrapped_key, iv, tag from lab_project_states where id = ${stateId} and project_id = ${project.id}
    `;
    return row ? this.open(project, row) : null;
  }

  /** Removes a state and its file. */
  async drop(stateId: string): Promise<void> {
    const [row] = await this.deps.sql<
      { storageKey: string }[]
    >`delete from lab_project_states where id = ${stateId} returning storage_key`;
    if (row) await this.deps.store.deletePrefix(row.storageKey).catch(ignoreDeleteFailure);
  }

  private async open(
    project: { tenantId: string | null },
    row: { storageKey: string; wrappedKey: Buffer; iv: Buffer; tag: Buffer },
  ): Promise<Buffer | null> {
    const stream = await this.deps.store.get(row.storageKey);
    if (!stream) return null;
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    const key = await this.deps.kms.unwrap(row.wrappedKey, scopeOf(project.tenantId));
    const decipher = createDecipheriv("aes-256-gcm", key, row.iv, { authTagLength: 16 });
    decipher.setAuthTag(row.tag);
    return Buffer.concat([decipher.update(Buffer.concat(chunks)), decipher.final()]);
  }

  /** Keeps the archive as the project's latest state, in place of the one before. */
  async saveLatest(project: { id: string; tenantId: string | null }, archive: Buffer): Promise<void> {
    const { sql, store, kms } = this.deps;
    const key = randomBytes(32);
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const body = Buffer.concat([cipher.update(archive), cipher.final()]);
    const tag = cipher.getAuthTag();
    const wrapped = await kms.wrap(key, scopeOf(project.tenantId));
    const storageKey = `${prefixOf(project.id)}${randomBytes(12).toString("hex")}.bin`;
    await store.put(storageKey, body);
    const [before] = await sql<{ storageKey: string }[]>`
      delete from lab_project_states where project_id = ${project.id} and kind = 'latest' returning storage_key
    `;
    await sql`
      insert into lab_project_states (tenant_id, project_id, kind, bytes, storage_key, wrapped_key, iv, tag)
      values (${project.tenantId}, ${project.id}, 'latest', ${archive.length}, ${storageKey}, ${wrapped}, ${iv}, ${tag})
    `;
    // The one before is unreadable already (its key is gone); its file goes too.
    if (before) await store.deletePrefix(before.storageKey).catch(ignoreDeleteFailure);
  }

  /** The project's latest state, or null. */
  async latest(project: { id: string; tenantId: string | null }): Promise<Buffer | null> {
    const { sql, store, kms } = this.deps;
    const [row] = await sql<{ storageKey: string; wrappedKey: Buffer; iv: Buffer; tag: Buffer }[]>`
      select storage_key, wrapped_key, iv, tag from lab_project_states where project_id = ${project.id} and kind = 'latest'
    `;
    if (!row) return null;
    const stream = await store.get(row.storageKey);
    if (!stream) return null;
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    const key = await kms.unwrap(row.wrappedKey, scopeOf(project.tenantId));
    const decipher = createDecipheriv("aes-256-gcm", key, row.iv, { authTagLength: 16 });
    decipher.setAuthTag(row.tag);
    return Buffer.concat([decipher.update(Buffer.concat(chunks)), decipher.final()]);
  }

  /** A deleted project's archives (their keys went with its rows). */
  async forget(projectId: string): Promise<void> {
    // The folder without its trailing slash: the store refuses a key with an empty part (ADR 0316).
    await this.deps.store.deletePrefix(prefixOf(projectId).slice(0, -1)).catch(ignoreDeleteFailure);
  }
}
