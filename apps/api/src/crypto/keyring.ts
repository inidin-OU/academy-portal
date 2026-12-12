// Tenant data keys protect individual fields and derive the wrapping key for an organisation's files.
import { hkdfSync, randomBytes } from "node:crypto";
import { KeyCache } from "./key-cache.js";
import type { Tx } from "../db/client.js";
import { ExternalKms, KeyDestroyedError, KeyUnavailableError, open, seal, type Kms, type PlatformKms } from "./kms.js";
import { tenantWrapping, wrapperFor, type TenantKeySource, type TenantWrapping } from "./tenant-wrap.js";

const PREFIX = "enc:v1:";

/** The organisation's file wrapping key from its data key (ADR 0448). */
const fileWrapKey = (dataKey: Buffer, tenantId: string) =>
  Buffer.from(hkdfSync("sha256", dataKey, Buffer.from(tenantId), "academy-files-v1", 32));
/** How long an unwrapped data key may be reused before asking the KMS again (bounds revocation delay). */
const CACHE_MS = 30_000;

interface KeyRow {
  id: string;
  version: number;
  provider: "platform" | "external";
  externalUrl: string | null;
  externalToken: Buffer | null;
  wrappedKey: Buffer | null;
  /** What wrapped a platform row's key (ADR 0618): the master key or a key in OVHcloud's KMS. */
  wrapSource: TenantKeySource;
  wrapRef: string | null;
  status: "active" | "retired" | "destroyed";
  createdAt: Date;
}

/** Public metadata for the organisation's key inventory, including retired and destroyed versions. */
export interface TenantKeyInfo {
  id: string;
  version: number;
  provider: "platform" | "external";
  externalUrl: string | null;
  status: KeyRow["status"];
  createdAt: string;
}

/** Encrypted JSON values are stored as `{ "$enc": "enc:v1:…" }`. */
export type SealedJson = { $enc: string };
/** Identifies stored JSON envelopes before the keyring opens them; older plain JSON is still readable. */
export const isSealedJson = (v: unknown): v is SealedJson =>
  typeof v === "object" && v !== null && typeof (v as SealedJson).$enc === "string";

/**
 * Per-tenant envelope encryption (HLD §14.3, §18.2). Field values are sealed
 * with AES-256-GCM under the tenant's active data key, bound to the tenant
 * and the field they belong to (so a ciphertext cannot be moved to another
 * tenant or column). Values written before encryption, or without a prefix,
 * read back as they are.
 */
export class Keyring {
  private readonly cache = new KeyCache();

  /** The services that wrap platform-managed keys (ADR 0618): the master key only, unless the settings name the KMS. */
  private readonly wrapping: TenantWrapping;

  constructor(
    private readonly platform: PlatformKms,
    wrapping?: TenantWrapping,
  ) {
    this.wrapping = wrapping ?? tenantWrapping(platform, null);
  }

  private kmsFor(row: KeyRow): Pick<Kms, "unwrap"> {
    if (row.provider === "external")
      return new ExternalKms(row.externalUrl!, this.platform.openSecret(row.externalToken!));
    const wrapper = wrapperFor(this.wrapping, row);
    if (!wrapper)
      throw new KeyUnavailableError(
        `this data key is wrapped by a key service the settings don't name (${row.wrapSource}${row.wrapRef ? ` ${row.wrapRef}` : ""})`,
      );
    return wrapper;
  }

  /**
   * Seals a copy for the admin console with its own key (ADR 0442): only while the tenant's active
   * data key is the platform's; null with a key service of its own (the console can't have it then).
   */
  async sealForConsole(tx: Tx, tenantId: string, plaintext: string): Promise<Buffer | null> {
    const row = await this.activeRow(tx, tenantId);
    return row.provider === "platform" ? this.platform.sealConsoleSecret(plaintext) : null;
  }

  /**
   * Opens a secret the admin console sealed with its own key (ADR 0442) for an organisation's row:
   * the key of a review model the platform runs for it (ADR 0486). Not the organisation's data key.
   */
  openConsoleSecret(sealedBase64: string): string {
    return this.platform.openSecret(Buffer.from(sealedBase64, "base64"));
  }

  /** Forgets cached keys (after rotation, revocation or destruction). */
  invalidate(): void {
    this.cache.clear();
  }

  /** Absolute expiry of the KMS authorisation a derived file key may reuse, or zero after invalidation. */
  cachedUntil(keyId: string): number {
    return this.cache.until(keyId);
  }

  private async unwrapRow(tenantId: string, row: KeyRow): Promise<Buffer> {
    if (row.status === "destroyed" || !row.wrappedKey) {
      this.cache.delete(row.id);
      throw new KeyDestroyedError("this data was encrypted with a destroyed key");
    }
    const cached = this.cache.get(row.id);
    if (cached) return cached.key;
    const key = await this.kmsFor(row).unwrap(row.wrappedKey, tenantId);
    this.cache.set(row.id, { key, until: Date.now() + CACHE_MS });
    return key;
  }

  private async activeRow(tx: Tx, tenantId: string): Promise<KeyRow> {
    const [row] = await tx<KeyRow[]>`select * from tenant_keys where tenant_id = ${tenantId} and status = 'active'`;
    if (row) return row;
    // First use: every tenant is encrypted by default, under a platform-managed key.
    await tx`select pg_advisory_xact_lock(hashtext('tenant-keys:' || ${tenantId}))`;
    const [again] = await tx<KeyRow[]>`select * from tenant_keys where tenant_id = ${tenantId} and status = 'active'`;
    if (again) return again;
    return this.createKey(tx, tenantId, { provider: "platform" });
  }

  /** Creates a new active data key (retiring the current one) under the given key service. */
  async createKey(
    tx: Tx,
    tenantId: string,
    opts: { provider: "platform" } | { provider: "external"; url: string; token: string },
  ): Promise<KeyRow> {
    const dataKey = randomBytes(32);
    const kms = opts.provider === "platform" ? this.wrapping.preferred : new ExternalKms(opts.url, opts.token);
    // An organisation's own key service wraps its own key; the platform's rows name the service of the settings.
    const wrap =
      opts.provider === "platform"
        ? { source: this.wrapping.preferred.source, ref: this.wrapping.preferred.ref }
        : { source: "platform" as const, ref: null };
    const wrapped = await kms.wrap(dataKey, tenantId);
    // Prove the key service can give it back before relying on it.
    const back = await kms.unwrap(wrapped, tenantId);
    if (!back.equals(dataKey)) throw new KeyUnavailableError("the key service did not return the same key");
    await tx`select pg_advisory_xact_lock(hashtext('tenant-keys:' || ${tenantId}))`;
    await tx`update tenant_keys set status = 'retired', retired_at = now() where tenant_id = ${tenantId} and status = 'active'`;
    const [{ next }] =
      (await tx`select coalesce(max(version), 0) + 1 as next from tenant_keys where tenant_id = ${tenantId}`) as unknown as [
        { next: number },
      ];
    const token = opts.provider === "external" ? this.platform.sealSecret(opts.token) : null;
    const [row] = await tx<KeyRow[]>`
      insert into tenant_keys (tenant_id, version, provider, external_url, external_token, wrapped_key, wrap_source, wrap_ref)
      values (${tenantId}, ${next}, ${opts.provider}, ${opts.provider === "external" ? opts.url : null}, ${token}, ${wrapped}, ${wrap.source}, ${wrap.ref})
      returning *
    `;
    this.cache.set(row!.id, { key: dataKey, until: Date.now() + CACHE_MS });
    // The console's copies of the seller data go with the platform's key (ADR 0442).
    if (opts.provider === "external")
      await tx`update marketplace_sellers set tax_number_platform = null, iban_platform = null where tenant_id = ${tenantId}`;
    return row!;
  }

  async listKeys(tx: Tx, tenantId: string): Promise<TenantKeyInfo[]> {
    const rows = await tx<KeyRow[]>`select * from tenant_keys where tenant_id = ${tenantId} order by version desc`;
    return rows.map((r) => ({
      id: r.id,
      version: r.version,
      provider: r.provider,
      externalUrl: r.externalUrl,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  /** Crypto-shredding: destroys every data key of the tenant. Irreversible. */
  async destroyAll(tx: Tx, tenantId: string): Promise<number> {
    const rows = await tx`
      update tenant_keys set status = 'destroyed', wrapped_key = null, external_token = null, retired_at = coalesce(retired_at, now())
      where tenant_id = ${tenantId} and status <> 'destroyed'
    `;
    // The console's copies of the seller data are shredded with the keys (ADR 0442).
    await tx`update marketplace_sellers set tax_number_platform = null, iban_platform = null where tenant_id = ${tenantId}`;
    this.invalidate();
    return rows.count;
  }

  /**
   * The key that wraps the organisation's stored files' data keys (ADR 0448): derived from its active
   * data key (HKDF, its own purpose), so a field's ciphertext and a file's wrapped key never share a key.
   */
  async fileKey(tx: Tx, tenantId: string): Promise<{ id: string; key: Buffer }> {
    const row = await this.activeRow(tx, tenantId);
    return { id: row.id, key: fileWrapKey(await this.unwrapRow(tenantId, row), tenantId) };
  }

  /**
   * The same, but only for a key that is already there: null where the organisation has none yet. The
   * store asks it in a connection of its own, which must never wait for a caller's transaction that is
   * creating the organisation's first key under its lock (ADR 0448).
   */
  async existingFileKey(tx: Tx, tenantId: string): Promise<{ id: string; key: Buffer } | null> {
    const [row] = await tx<KeyRow[]>`select * from tenant_keys where tenant_id = ${tenantId} and status = 'active'`;
    if (!row) return null;
    return { id: row.id, key: fileWrapKey(await this.unwrapRow(tenantId, row), tenantId) };
  }

  /** The same for a key a file names; KeyDestroyedError when it is gone (crypto-shredded or erased with the organisation). */
  async fileKeyById(tx: Tx, tenantId: string, keyId: string): Promise<Buffer> {
    const [row] = await tx<KeyRow[]>`select * from tenant_keys where id = ${keyId} and tenant_id = ${tenantId}`;
    if (!row) throw new KeyDestroyedError("the key for this file no longer exists");
    return fileWrapKey(await this.unwrapRow(tenantId, row), tenantId);
  }

  async encrypt(tx: Tx, tenantId: string, field: string, plaintext: string): Promise<string> {
    const row = await this.activeRow(tx, tenantId);
    const key = await this.unwrapRow(tenantId, row);
    return `${PREFIX}${row.id}:${seal(key, Buffer.from(plaintext, "utf8"), `${tenantId}:${field}`).toString("base64")}`;
  }

  async decrypt(tx: Tx, tenantId: string, field: string, value: string): Promise<string> {
    if (!value.startsWith(PREFIX)) return value;
    const [keyId, body] = value.slice(PREFIX.length).split(":") as [string, string];
    const [row] = await tx<KeyRow[]>`select * from tenant_keys where id = ${keyId} and tenant_id = ${tenantId}`;
    if (!row) throw new KeyDestroyedError("the key for this data no longer exists");
    const key = await this.unwrapRow(tenantId, row);
    return open(key, Buffer.from(body, "base64"), `${tenantId}:${field}`).toString("utf8");
  }

  async sealJson(tx: Tx, tenantId: string, field: string, value: unknown): Promise<SealedJson> {
    return { $enc: await this.encrypt(tx, tenantId, field, JSON.stringify(value)) };
  }

  async openJson<T>(tx: Tx, tenantId: string, field: string, value: unknown): Promise<T> {
    return (isSealedJson(value) ? JSON.parse(await this.decrypt(tx, tenantId, field, value.$enc)) : value) as T;
  }

  /** Decrypts, or returns `fallback` when the key is gone or unavailable (for list views). */
  async decryptOr(tx: Tx, tenantId: string, field: string, value: string, fallback: string): Promise<string> {
    try {
      return await this.decrypt(tx, tenantId, field, value);
    } catch (err) {
      if (err instanceof KeyDestroyedError || err instanceof KeyUnavailableError) return fallback;
      throw err;
    }
  }

  /** Id of the key a stored value was encrypted with (null for plaintext). */
  static keyIdOf(value: unknown): string | null {
    const s = isSealedJson(value) ? value.$enc : value;
    return typeof s === "string" && s.startsWith(PREFIX) ? s.slice(PREFIX.length).split(":")[0]! : null;
  }
}
