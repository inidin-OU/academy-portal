// What wraps an organisation's platform-managed data key: the master key (LocalKms) or a service key in OVHcloud's KMS.
import { KeyUnavailableError, type Kms } from "./kms.js";
import { OkmsCipher, type OkmsConnection } from "./okms.js";

/**
 * The tenant keyring's key services (ADR 0618). An organisation's data key with provider `platform` is wrapped
 * by one of them, and `tenant_keys.wrap_source`/`wrap_ref` say which:
 *
 * - `platform`: KMS_MASTER_KEY (LocalKms, AES-256-GCM with the AAD `dek:<tenant>`), as before.
 * - `okms`: a symmetric service key in OVHcloud's KMS, bound to the context `academy-tenant-key:<tenant>`, so a
 *   wrapped key copied to another organisation's row doesn't open. The key never leaves the KMS.
 *
 * New keys go to the preferred service (TENANT_KEY_SOURCE); the re-wrap (tenant-rewrap.ts) moves the others.
 * Keys of an organisation's own key service (provider `external`) are not touched here.
 */

/** The service that wrapped a platform-managed tenant key. */
export type TenantKeySource = "platform" | "okms";

/** Wraps and opens an organisation's data key, bound to the organisation. */
export interface TenantKeyWrapper {
  source: TenantKeySource;
  /** The KMS key's id, or null for the master key. */
  ref: string | null;
  wrap(dataKey: Buffer, tenantId: string): Promise<Buffer>;
  /** KeyUnavailableError when the service can't or won't open it. */
  unwrap(wrapped: Buffer, tenantId: string): Promise<Buffer>;
}

/** The service new keys go to, and every service a stored key may be wrapped by (the preferred one among them). */
export interface TenantWrapping {
  preferred: TenantKeyWrapper;
  wrappers: TenantKeyWrapper[];
}

/** What the KMS calls need: OkmsCipher, or a stand-in in tests. */
export type OkmsSealer = Pick<OkmsCipher, "encrypt" | "decrypt">;

/** The master key's wrapping, as the keyring always did (LocalKms.wrap/unwrap). */
export function platformTenantWrapper(kms: Kms): TenantKeyWrapper {
  return {
    source: "platform",
    ref: null,
    wrap: (dataKey, tenantId) => kms.wrap(dataKey, tenantId),
    unwrap: (wrapped, tenantId) => kms.unwrap(wrapped, tenantId),
  };
}

const okmsContext = (tenantId: string) => `academy-tenant-key:${tenantId}`;

/** A service key in OVHcloud's KMS; the stored value is the KMS's ciphertext (a JWE) as UTF-8 bytes. */
export function okmsTenantWrapper(
  connection: OkmsConnection,
  cipher: OkmsSealer = new OkmsCipher(connection),
): TenantKeyWrapper {
  return {
    source: "okms",
    ref: connection.keyId,
    wrap: async (dataKey, tenantId) => Buffer.from(await cipher.encrypt(dataKey, okmsContext(tenantId)), "utf8"),
    unwrap: async (wrapped, tenantId) => {
      try {
        return await cipher.decrypt(wrapped.toString("utf8"), okmsContext(tenantId));
      } catch (err) {
        throw new KeyUnavailableError(`the KMS did not open this data key: ${(err as Error).message}`);
      }
    },
  };
}

/**
 * The keyring's services from the settings: with a KMS connection (TENANT_KEY_SOURCE=okms) new keys go there and
 * the master key still opens what the re-wrap hasn't moved yet; without one, the master key only.
 */
export function tenantWrapping(kms: Kms, okms: OkmsConnection | null, sealer?: OkmsSealer): TenantWrapping {
  const platform = platformTenantWrapper(kms);
  if (!okms) return { preferred: platform, wrappers: [platform] };
  const remote = okmsTenantWrapper(okms, sealer);
  return { preferred: remote, wrappers: [remote, platform] };
}

/** Back to the master key (a rollback): the master key wraps, the KMS (when the settings name it) still opens. */
export function tenantWrappingBack(kms: Kms, okms: OkmsConnection | null, sealer?: OkmsSealer): TenantWrapping {
  const platform = platformTenantWrapper(kms);
  return { preferred: platform, wrappers: okms ? [platform, okmsTenantWrapper(okms, sealer)] : [platform] };
}

/** The wrapper a stored row names, or null when the settings name no such service. */
export function wrapperFor(
  wrapping: TenantWrapping,
  row: { wrapSource: TenantKeySource; wrapRef: string | null },
): TenantKeyWrapper | null {
  return (
    wrapping.wrappers.find((w) => w.source === row.wrapSource && (w.ref ?? null) === (row.wrapRef ?? null)) ?? null
  );
}
