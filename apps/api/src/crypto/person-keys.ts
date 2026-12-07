/** The person's own data keys (ADR 0138): seals and opens the companion's values under them. */
import { randomBytes } from "node:crypto";
import { KeyCache } from "./key-cache.js";
import type { Tx } from "../db/client.js";
import { KeyDestroyedError, KeyUnavailableError, open, seal, type PlatformKms } from "./kms.js";
import { isSealedJson, type Keyring, type SealedJson } from "./keyring.js";

const PREFIX = "penc:v1:";
/** The organisation's sealing, from before ADR 0138: still read, then sealed again. */
const TENANT_PREFIX = "enc:v1:";
/** How long an unwrapped data key may be reused before asking the key service again. */
const CACHE_MS = 30_000;

interface PersonKeyRow {
  id: string;
  version: number;
  wrappedKey: Buffer | null;
  status: "active" | "retired" | "destroyed";
}

/** Whose value is read and under which field; `purpose` goes into the key audit ("read" when left out). */
export interface PersonRead {
  tenantId: string;
  userId: string;
  field: string;
  purpose?: string;
}

/**
 * Data keys that belong to one person (ADR 0138), for what they write with the AI learning
 * companion. Values are sealed with AES-256-GCM under the person's key and bound to the person
 * and the field. The key is wrapped by the platform's key service only, never by an
 * organisation's (BYOK keeps its own data, not this). Key rows are visible to the person's own
 * sessions alone (row-level security on `app.user_id`), so every method needs a transaction
 * acting as that person: `withTenant(sql, { tenantId, userId }, …)`.
 */
export class PersonKeyring {
  private readonly cache = new KeyCache();

  constructor(
    private readonly platform: PlatformKms,
    /** Reads values sealed under the organisation's key before ADR 0138. */
    private readonly tenantKeys: Keyring,
  ) {}

  /** The key service's context: a person's keys can't be unwrapped as anyone else's. */
  private static context = (userId: string) => `person:user:${userId}`;

  invalidate(): void {
    this.cache.clear();
  }

  private async unwrap(tx: Tx, userId: string, row: PersonKeyRow, purpose: string): Promise<Buffer> {
    if (row.status === "destroyed" || !row.wrappedKey) {
      this.cache.delete(row.id);
      throw new KeyDestroyedError("this data was encrypted with a destroyed key");
    }
    const cached = this.cache.get(row.id);
    if (cached) return cached.key;
    const key = await this.platform.unwrap(row.wrappedKey, PersonKeyring.context(userId));
    await tx`insert into person_key_audit (owner_kind, owner_id, key_id, purpose) values ('user', ${userId}, ${row.id}, ${purpose})`;
    this.cache.set(row.id, { key, until: Date.now() + CACHE_MS });
    return key;
  }

  private async activeRow(tx: Tx, userId: string): Promise<PersonKeyRow> {
    const find = () =>
      tx<
        PersonKeyRow[]
      >`select id, version, wrapped_key, status from person_keys where owner_kind = 'user' and owner_id = ${userId} and status = 'active'`;
    const [row] = await find();
    if (row) return row;
    await tx`select pg_advisory_xact_lock(hashtext('person-keys:' || ${userId}))`;
    const [again] = await find();
    if (again) return again;
    const dataKey = randomBytes(32);
    const wrapped = await this.platform.wrap(dataKey, PersonKeyring.context(userId));
    const [{ next }] =
      (await tx`select coalesce(max(version), 0) + 1 as next from person_keys where owner_kind = 'user' and owner_id = ${userId}`) as unknown as [
        { next: number },
      ];
    const [created] = await tx<PersonKeyRow[]>`
      insert into person_keys (owner_kind, owner_id, version, wrapped_key) values ('user', ${userId}, ${next}, ${wrapped})
      returning id, version, wrapped_key, status
    `;
    this.cache.set(created!.id, { key: dataKey, until: Date.now() + CACHE_MS });
    return created!;
  }

  async encrypt(tx: Tx, userId: string, field: string, plaintext: string): Promise<string> {
    const row = await this.activeRow(tx, userId);
    const key = await this.unwrap(tx, userId, row, "write");
    return `${PREFIX}${row.id}:${seal(key, Buffer.from(plaintext, "utf8"), `${userId}:${field}`).toString("base64")}`;
  }

  /**
   * Reads a value of the person's. Values from before ADR 0138 (sealed under the organisation's
   * key, or plain) still read; the start-up job seals them again under the person's key.
   */
  async decrypt(tx: Tx, { tenantId, userId, field, purpose = "read" }: PersonRead, value: string): Promise<string> {
    if (value.startsWith(TENANT_PREFIX)) return this.tenantKeys.decrypt(tx, tenantId, field, value);
    if (!value.startsWith(PREFIX)) return value;
    const [keyId, body] = value.slice(PREFIX.length).split(":") as [string, string];
    // Only the person's own key rows are visible: anyone else finds no key.
    const [row] = await tx<
      PersonKeyRow[]
    >`select id, version, wrapped_key, status from person_keys where id = ${keyId} and owner_kind = 'user' and owner_id = ${userId}`;
    if (!row) throw new KeyDestroyedError("the key for this data no longer exists");
    const key = await this.unwrap(tx, userId, row, purpose);
    return open(key, Buffer.from(body, "base64"), `${userId}:${field}`).toString("utf8");
  }

  async sealJson(tx: Tx, userId: string, field: string, value: unknown): Promise<SealedJson> {
    return { $enc: await this.encrypt(tx, userId, field, JSON.stringify(value)) };
  }

  async openJson<T>(tx: Tx, read: PersonRead, value: unknown): Promise<T> {
    return (isSealedJson(value) ? JSON.parse(await this.decrypt(tx, read, value.$enc)) : value) as T;
  }

  /** Decrypts, or returns `fallback` when the key is gone or unavailable (for list views). */
  async decryptOr(tx: Tx, read: PersonRead, value: string, fallback: string): Promise<string> {
    try {
      return await this.decrypt(tx, read, value);
    } catch (err) {
      if (err instanceof KeyDestroyedError || err instanceof KeyUnavailableError) return fallback;
      throw err;
    }
  }

  /** Whether a stored value is already sealed under a person's key. */
  static sealed(value: unknown): boolean {
    const s = isSealedJson(value) ? value.$enc : value;
    return typeof s === "string" && s.startsWith(PREFIX);
  }
}
