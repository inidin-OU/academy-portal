import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { outboundFetch } from "../integrations/http.js";

import { KeyDestroyedError, KeyUnavailableError } from "./kms-errors.js";

export { KeyDestroyedError, KeyUnavailableError };

/**
 * Key-encryption service: wraps and unwraps per-tenant data keys. The data
 * key never leaves memory unwrapped; only its wrapped form is stored.
 */
export interface Kms {
  wrap(dataKey: Buffer, tenantId: string): Promise<Buffer>;
  unwrap(wrapped: Buffer, tenantId: string): Promise<Buffer>;
}

/** The platform's own key service also protects small secrets (e.g. a tenant key service's access token). */
export interface PlatformKms extends Kms {
  /** A secret of the portal's own (people's, organisations', its signing keys): the master key only. */
  sealSecret(secret: string): Buffer;
  /**
   * A secret the admin console manages too (ADR 0442): the platform's provider keys, its own AI,
   * search and knowledge connections, the mail relay, proxies, platform messages. Sealed with the
   * console's key, which the console holds instead of the master key.
   */
  sealConsoleSecret(secret: string): Buffer;
  /** Opens either: a value that starts with `CK1` with the console's key, any other with the master key. */
  openSecret(sealed: Buffer): string;
}

/** What starts a value sealed with the console's key (ADR 0442); the rest is iv(12) | tag(16) | ciphertext. */
export const CONSOLE_PREFIX = Buffer.from("CK1");
const CONSOLE_AAD = "console-secret";

/** Whether a sealed value is the console's (ADR 0442). */
export const isConsoleSealed = (sealed: Buffer) =>
  sealed.length > CONSOLE_PREFIX.length + 28 && sealed.subarray(0, CONSOLE_PREFIX.length).equals(CONSOLE_PREFIX);

/** Seals with the console's key: `CK1` | iv | tag | ciphertext, AAD `console-secret`. */
export function sealConsole(consoleKey: Buffer, secret: string): Buffer {
  return Buffer.concat([CONSOLE_PREFIX, seal(consoleKey, Buffer.from(secret, "utf8"), CONSOLE_AAD)]);
}

/** Opens what sealConsole sealed. */
export function openConsole(consoleKey: Buffer, sealed: Buffer): string {
  return open(consoleKey, sealed.subarray(CONSOLE_PREFIX.length), CONSOLE_AAD).toString("utf8");
}

/** AES-256-GCM: iv(12) | tag(16) | ciphertext. */
export function seal(key: Buffer, plaintext: Buffer, aad: string): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad));
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

export function open(key: Buffer, sealed: Buffer, aad: string): Buffer {
  const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, 12), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(sealed.subarray(12, 28));
  return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
}

/**
 * Platform-managed key encryption with a master key from configuration. In
 * production this is the cloud KMS (AWS KMS / GCP KMS / Vault Transit) behind
 * the same interface; the master key never sits next to the data.
 */
export class LocalKms implements PlatformKms {
  /**
   * @param consoleKey the console's key (CONSOLE_KMS_KEY, ADR 0442). Without it (an older setup) the
   * console's secrets are sealed with the master key as before, and `CK1` values can't be opened.
   */
  constructor(
    private readonly masterKey: Buffer,
    private readonly consoleKey: Buffer | null = null,
  ) {
    if (masterKey.length !== 32) throw new Error("the KMS master key must be 32 bytes");
    if (consoleKey && consoleKey.length !== 32) throw new Error("the console's KMS key must be 32 bytes");
    if (consoleKey?.equals(masterKey)) throw new Error("the console's KMS key must differ from the master key");
  }
  /** Whether the console's key is set (ADR 0442). */
  get hasConsoleKey() {
    return this.consoleKey !== null;
  }
  async wrap(dataKey: Buffer, tenantId: string) {
    return seal(this.masterKey, dataKey, `dek:${tenantId}`);
  }
  async unwrap(wrapped: Buffer, tenantId: string) {
    try {
      return open(this.masterKey, wrapped, `dek:${tenantId}`);
    } catch {
      throw new KeyUnavailableError("the platform key could not unwrap this data key");
    }
  }
  sealSecret(secret: string) {
    return seal(this.masterKey, Buffer.from(secret, "utf8"), "secret");
  }
  sealConsoleSecret(secret: string) {
    return this.consoleKey ? sealConsole(this.consoleKey, secret) : this.sealSecret(secret);
  }
  openSecret(sealed: Buffer) {
    if (this.consoleKey && isConsoleSealed(sealed)) {
      try {
        return openConsole(this.consoleKey, sealed);
      } catch {
        // A master-sealed value whose random iv happens to start with `CK1`: opened below.
      }
    }
    return open(this.masterKey, sealed, "secret").toString("utf8");
  }
}

/**
 * Bring-your-own-key: the tenant runs the key service and keeps the key.
 * The platform calls it to wrap/unwrap data keys (`POST {url}/wrap`,
 * `POST {url}/unwrap`, bearer token). If the tenant revokes access, their
 * encrypted data becomes unreadable to the platform at once.
 */
export class ExternalKms implements Kms {
  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly timeoutMs = 3000,
  ) {}

  private async call(
    op: "wrap" | "unwrap",
    field: "plaintext" | "ciphertext",
    value: Buffer,
    tenantId: string,
  ): Promise<Buffer> {
    let res: Response;
    try {
      res = await outboundFetch(`${this.url.replace(/\/$/, "")}/${op}`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.token}` },
        body: JSON.stringify({ [field]: value.toString("base64"), context: { tenantId } }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new KeyUnavailableError(`the tenant key service is unreachable: ${(err as Error).message}`);
    }
    if (!res.ok) throw new KeyUnavailableError(`the tenant key service refused to ${op} (${res.status})`);
    const body = (await res.json()) as Record<string, string>;
    const out = body[op === "wrap" ? "ciphertext" : "plaintext"];
    if (!out) throw new KeyUnavailableError("the tenant key service returned no key material");
    return Buffer.from(out, "base64");
  }

  wrap(dataKey: Buffer, tenantId: string) {
    return this.call("wrap", "plaintext", dataKey, tenantId);
  }
  unwrap(wrapped: Buffer, tenantId: string) {
    return this.call("unwrap", "ciphertext", wrapped, tenantId);
  }
}
