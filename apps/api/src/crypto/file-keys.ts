// Wraps file data keys under a platform or organisation key and enforces each key provider's validity period.
import { randomBytes } from "node:crypto";
import { type Sql, withTenant } from "../db/client.js";
import { type FileKeyring, looksLikeId, type OrganisationKeyring } from "../storage/sealed.js";
import type { Keyring } from "./keyring.js";
import { KeyCache } from "./key-cache.js";
import { KeyUnavailableError, open, seal } from "./kms.js";
import { OkmsCipher, type OkmsConnection, OkmsError } from "./okms.js";
import { warnIgnored } from "../logging/ignored.js";

/**
 * The file key (ADR 0448): one key of 32 bytes that wraps every stored file's own data key. It lies in
 * the table file_keys only wrapped, by the key service the settings name:
 *
 * - `okms`: a symmetric key in OVHcloud's KMS. The file key is opened there when the API starts and
 *   every ten minutes after; it never lies on the server unwrapped. Taking the API's access away in
 *   the KMS makes the files unreadable within ten minutes, also for whoever has the server.
 * - `platform` (until the KMS key exists): KMS_MASTER_KEY in the API's settings. A copy of the disks,
 *   the data folder or a backup can't be read without it; whoever has the server's settings too can.
 *
 * Switching the service (platform → okms) wraps the file keys anew when the API starts: the files
 * stay as they are. Retired keys stay, wrapped the same way, for the files sealed with them.
 */

/** Identifies the provider needed to open a stored platform file key. */
export type FileKeySource = "platform" | "okms";

interface Row {
  id: string;
  source: FileKeySource;
  ref: string | null;
  wrapped: Buffer;
  status: "active" | "retired";
}

/** What wraps and opens a file key. */
export interface KeyWrapper {
  source: FileKeySource;
  /** What the wrapping names: the KMS key's id, or null for the platform's key. */
  ref: string | null;
  wrap(fileKey: Buffer): Promise<Buffer>;
  unwrap(wrapped: Buffer): Promise<Buffer>;
}

const CONTEXT = "academy-file-key";

/** Wraps file keys locally with a dedicated context under the configured platform master key. */
export function platformWrapper(masterKey: Buffer): KeyWrapper {
  return {
    source: "platform",
    ref: null,
    wrap: async (fileKey) => seal(masterKey, fileKey, CONTEXT),
    unwrap: async (wrapped) => open(masterKey, wrapped, CONTEXT),
  };
}

/** Wraps file keys with the remote key identified by the OKMS connection. */
export function okmsWrapper(connection: OkmsConnection): KeyWrapper {
  const cipher = new OkmsCipher(connection);
  return {
    source: "okms",
    ref: connection.keyId,
    wrap: async (fileKey) => Buffer.from(await cipher.encrypt(fileKey, CONTEXT), "utf8"),
    unwrap: async (wrapped) => cipher.decrypt(wrapped.toString("utf8"), CONTEXT),
  };
}

/** How often the keys are opened again, and how long a passing trouble of the KMS keeps them. */
const REFRESH_MS = 10 * 60 * 1000;
const GRACE_MS = 60 * 60 * 1000;

/** Loads and refreshes platform file keys, retaining retired versions for previously written objects. */
export class FileKeys implements FileKeyring {
  private keys = new Map<string, Buffer>();
  private activeId: string | null = null;
  private loading: Promise<void> | null = null;
  private lastOk = 0;
  private why = "the file keys are not open yet";
  private retryAt = 0;

  constructor(
    private readonly deps: {
      sql: Sql;
      /** The service new and rewrapped keys go to. */
      preferred: KeyWrapper;
      /** Every service a key may be wrapped by now (the preferred one among them). */
      wrappers: KeyWrapper[];
      log?: { warn(obj: unknown, msg?: string): void; info?(obj: unknown, msg?: string): void };
      now?: () => number;
    },
  ) {}

  private now() {
    return this.deps.now?.() ?? Date.now();
  }

  private wrapperFor(row: Row): KeyWrapper | null {
    return this.deps.wrappers.find((w) => w.source === row.source && (w.ref ?? null) === (row.ref ?? null)) ?? null;
  }

  /** Opens every file key (making the first one), and wraps those of another service anew with the preferred one. */
  async load(): Promise<void> {
    const sql = this.deps.sql;
    let rows = await sql<Row[]>`select id, source, ref, wrapped, status from file_keys order by created_at`;
    if (!rows.some((r) => r.status === "active")) {
      const fileKey = randomBytes(32);
      const wrapped = await this.deps.preferred.wrap(fileKey);
      // Two API processes starting at once: one key only (the unique index on the active one).
      await sql`insert into file_keys (source, ref, wrapped, status) values (${this.deps.preferred.source}, ${this.deps.preferred.ref}, ${wrapped}, 'active') on conflict do nothing`;
      rows = await sql<Row[]>`select id, source, ref, wrapped, status from file_keys order by created_at`;
    }
    const keys = new Map<string, Buffer>();
    for (const row of rows) {
      const wrapper = this.wrapperFor(row);
      if (!wrapper) {
        this.deps.log?.warn(
          { fileKey: row.id, source: row.source },
          "a file key is wrapped by a key service the settings don't name: its files can't be read",
        );
        continue;
      }
      const key = await wrapper.unwrap(row.wrapped);
      if (key.length !== 32) throw new Error("a file key opened to the wrong length");
      keys.set(row.id, key);
      const preferred = this.deps.preferred;
      if (row.source !== preferred.source || (row.ref ?? null) !== (preferred.ref ?? null)) {
        const again = await preferred.wrap(key);
        await sql`update file_keys set source = ${preferred.source}, ref = ${preferred.ref}, wrapped = ${again}, rewrapped_at = now() where id = ${row.id}`;
        this.deps.log?.info?.(
          { fileKey: row.id, from: row.source, to: preferred.source },
          "file key wrapped anew by the key service of the settings",
        );
      }
    }
    const active = rows.find((r) => r.status === "active");
    if (!active || !keys.has(active.id)) throw new KeyUnavailableError("the active file key can't be opened");
    this.keys = keys;
    this.activeId = active.id;
    this.lastOk = this.now();
  }

  /** Opens the keys again; a refusal of the KMS closes them at once, a passing trouble after an hour. */
  async refresh(): Promise<void> {
    try {
      await this.load();
    } catch (err) {
      const refused = err instanceof OkmsError && err.kind === "refused";
      if (refused || this.now() - this.lastOk > GRACE_MS) {
        this.keys = new Map();
        this.activeId = null;
        this.why = `the file keys are closed: ${(err as Error).message}`;
      }
      this.deps.log?.warn({ err }, "the file keys could not be opened again");
    }
  }

  /** Every ten minutes, from the start; the timer doesn't keep the process alive. */
  start(): () => void {
    void this.ready().catch(
      warnIgnored(
        "crypto.file-keys-first",
        "the file keys couldn't be read at the start: the timer tries again in ten minutes",
      ),
    );
    const timer = setInterval(() => void this.refresh(), REFRESH_MS);
    timer.unref();
    return () => clearInterval(timer);
  }

  private async ready(): Promise<void> {
    if (this.activeId) return;
    // Closed: asked again at most every 30 seconds, not on every request.
    if (this.now() < this.retryAt) throw new KeyUnavailableError(this.why);
    this.loading ??= this.load().finally(() => {
      this.loading = null;
    });
    try {
      await this.loading;
    } catch (err) {
      this.retryAt = this.now() + 30_000;
      this.why = `the file keys can't be opened: ${(err as Error).message}`;
      throw new KeyUnavailableError(this.why);
    }
  }

  async current(): Promise<{ id: string; key: Buffer }> {
    await this.ready();
    const key = this.activeId ? this.keys.get(this.activeId) : undefined;
    if (!this.activeId || !key) throw new KeyUnavailableError(this.why);
    return { id: this.activeId, key };
  }

  async byId(id: string): Promise<Buffer> {
    await this.ready();
    const key = this.keys.get(id);
    if (!key) throw new KeyUnavailableError(this.activeId ? "the file key this file names can't be opened" : this.why);
    return key;
  }
}

/** A new organisation can appear shortly after a negative lookup. */
const UNKNOWN_ID_CACHE_MS = 30_000;
const ID_CACHE_MS = 10 * 60 * 1000;

/**
 * The organisations' keys for their stored files (ADR 0448): an object belongs to the organisation
 * whose id is a segment of its key (`videos/<tenant>/…`, `exports/<tenant>/…`). Its data key is
 * wrapped by a key derived from the organisation's data key in the keyring: the platform's, or the
 * organisation's own key service (bring your own key), so revoking that access makes its files
 * unreadable to the platform. An erased organisation's keys go with it, and with them its files in
 * every copy. Derived file keys inherit the original KMS authorisation's absolute expiry.
 */
export class OrganisationFileKeys implements OrganisationKeyring {
  private ids = new Map<string, { tenant: boolean; until: number }>();
  private readonly keys = new KeyCache<{ key: Buffer; id: string; until: number }>(() => this.now());

  constructor(private readonly deps: { sql: Sql; keyring: Keyring; now?: () => number }) {}

  private now() {
    return this.deps.now?.() ?? Date.now();
  }

  /** A known destruction or invalidation of the underlying key ends the derived key's lease too. */
  private cached(name: string) {
    const entry = this.keys.get(name);
    if (entry && Math.min(entry.until, this.deps.keyring.cachedUntil(entry.id)) > this.now()) return entry;
    this.keys.delete(name);
    return undefined;
  }

  private async isTenant(id: string): Promise<boolean> {
    const known = this.ids.get(id);
    if (known && known.until > this.now()) return known.tenant;
    // As that organisation: the row is visible to it alone (its policy), so no other row is read.
    const rows = await withTenant(
      this.deps.sql,
      { tenantId: id, system: true },
      (tx) => tx`select 1 as one from tenants where id = ${id}`,
    );
    const tenant = rows.length > 0;
    // Not (yet) one: asked again soon, as the organisation may be in a sign-up not yet committed.
    this.ids.set(id, { tenant, until: this.now() + (tenant ? ID_CACHE_MS : UNKNOWN_ID_CACHE_MS) });
    return tenant;
  }

  async tenantOf(objectKey: string): Promise<string | null> {
    for (const segment of objectKey.split("/")) {
      if (!looksLikeId(segment)) continue;
      const id = segment.toLowerCase();
      if (await this.isTenant(id)) return id;
    }
    return null;
  }

  /**
   * The organisation's key for new files, or null while it has none yet: never made here, in a
   * connection of its own, as the caller's transaction may be making it under its lock (the first
   * field sealed in the same request). Such a file takes the platform's file key; the sweep wraps it
   * anew under the organisation's key later.
   */
  async current(tenantId: string): Promise<{ id: string; key: Buffer } | null> {
    const cached = this.cached(`current:${tenantId}`);
    if (cached) return { id: cached.id, key: cached.key };
    const k = await withTenant(this.deps.sql, { tenantId, system: true }, (tx) =>
      this.deps.keyring.existingFileKey(tx, tenantId),
    );
    if (k) this.keys.set(`current:${tenantId}`, { ...k, until: this.deps.keyring.cachedUntil(k.id) });
    return k;
  }

  async byId(tenantId: string, keyId: string): Promise<Buffer> {
    const cached = this.cached(`${tenantId}:${keyId}`);
    if (cached) return cached.key;
    const key = await withTenant(this.deps.sql, { tenantId, system: true }, (tx) =>
      this.deps.keyring.fileKeyById(tx, tenantId, keyId),
    );
    this.keys.set(`${tenantId}:${keyId}`, { key, id: keyId, until: this.deps.keyring.cachedUntil(keyId) });
    return key;
  }

  /** Forgets what it keeps (after a rotation or a destruction, as the keyring's invalidate). */
  invalidate(): void {
    this.keys.clear();
  }
}
