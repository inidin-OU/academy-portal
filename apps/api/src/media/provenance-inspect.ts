/**
 * Reads a file's Content Credentials with the C2PA library and checks them against the trust lists, the way a
 * verifier would; also whose credentials a file that came signed carries.
 */
import { createReadStream } from "node:fs";
import { open } from "node:fs/promises";
import { C2PA_READ, library, trustSettings } from "./provenance-library.js";
import type { Asset, ContentCredentialsConfig, Credentials, CredentialsSeen } from "./provenance-types.js";
import { mayCarryC2pa, mediaType } from "./provenance-xmp.js";

interface ManifestStoreJson {
  active_manifest?: string;
  validation_state?: string;
  manifests?: Record<
    string,
    {
      signature_info?: { issuer?: string; common_name?: string; time?: string };
      assertions?: {
        label: string;
        data?: { actions?: { digitalSourceType?: string }[]; "Iptc4xmpExt:DigitalSourceType"?: string };
      }[];
      ingredients?: { digital_source_type?: string }[];
    }
  >;
}

/**
 * Reads the file's Content Credentials with the C2PA library and checks them against the trust
 * list: what a verifier would see. null where the library isn't here or the format isn't one it is
 * asked about. Nothing is fetched while reading (no remote manifests, no OCSP): the file is a stranger's.
 */
export async function inspectCredentials(
  config: ContentCredentialsConfig,
  data: Buffer,
): Promise<CredentialsSeen | null> {
  const type = mediaType(data);
  if (!type || !C2PA_READ.has(type)) return null;
  return inspectAsset(config, { buffer: data, mimeType: type }, () => mayCarryC2pa(data));
}

/** The same for a file where it lies: read by the library from the disk, never whole into memory (ADR 0320). */
export async function inspectCredentialsFile(
  config: ContentCredentialsConfig,
  path: string,
): Promise<CredentialsSeen | null> {
  const type = mediaType(await headOf(path));
  if (!type || !C2PA_READ.has(type)) return null;
  return inspectAsset(config, { path, mimeType: type }, () => fileMayCarryC2pa(path));
}

/** The first bytes of a file: enough to tell what it is. */
export async function headOf(path: string): Promise<Buffer> {
  const file = await open(path, "r");
  try {
    const head = Buffer.alloc(64);
    const { bytesRead } = await file.read(head, 0, 64, 0);
    return head.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}

/** `mayCarryC2pa` for a file on disk: read through once, piece by piece. */
async function fileMayCarryC2pa(path: string): Promise<boolean> {
  const needles = [Buffer.from("c2pa", "latin1"), Buffer.from("jumb", "latin1")];
  const found = [false, false];
  let tail = Buffer.alloc(0);
  for await (const chunk of createReadStream(path, { highWaterMark: 1024 * 1024 })) {
    const piece = Buffer.concat([tail, chunk as Buffer]);
    needles.forEach((n, i) => {
      if (!found[i] && piece.includes(n)) found[i] = true;
    });
    if (found[0] && found[1]) return true;
    tail = piece.subarray(Math.max(0, piece.length - 3));
  }
  return false;
}

/** Reads one file, in memory or on disk, and says what its Content Credentials are worth. */
async function inspectAsset(
  config: ContentCredentialsConfig,
  asset: Asset,
  mayCarry: () => boolean | Promise<boolean>,
): Promise<CredentialsSeen | null> {
  const lib = await library();
  if (!lib) return null;
  const settings = JSON.stringify({
    trust: trustSettings(config),
    verify: { verify_trust: true, verify_timestamp_trust: true, ocsp_fetch: false, remote_manifest_fetch: false },
  });
  let store: ManifestStoreJson;
  try {
    const reader = await lib.Reader.fromAsset(asset, settings);
    if (!reader) return { state: "none", ai: false, signer: null };
    store = reader.json() as ManifestStoreJson;
  } catch (err) {
    // Unreadable: a damaged manifest where the bytes look like one, else simply none.
    if (!(await mayCarry())) return { state: "none", ai: false, signer: null };
    console.warn(`Content Credentials could not be read: ${(err as Error).message}`);
    return { state: "invalid", ai: false, signer: null };
  }
  const manifests = Object.values(store.manifests ?? {});
  const active = store.manifests?.[store.active_manifest ?? ""];
  if (!active) return { state: "none", ai: false, signer: null };
  // Said by an action's digital source type, or kept as metadata (what an uploader stated, ADR 0317); in any manifest of the file.
  // An ingredient without a manifest of its own may say it too (C2PA 2.4 §18.16.11, ADR 0385).
  const ai = manifests.some(
    (m) =>
      (m.assertions ?? []).some(
        (a) =>
          (a.label.startsWith("c2pa.actions") &&
            (a.data?.actions ?? []).some((x) => /trainedAlgorithmicMedia$/i.test(x.digitalSourceType ?? ""))) ||
          (a.label.startsWith("c2pa.metadata") &&
            /trainedAlgorithmicMedia$/i.test(a.data?.["Iptc4xmpExt:DigitalSourceType"] ?? "")),
      ) || (m.ingredients ?? []).some((i) => /trainedAlgorithmicMedia$/i.test(i.digital_source_type ?? "")),
  );
  const state =
    store.validation_state === "Trusted" ? "trusted" : store.validation_state === "Valid" ? "unrecognised" : "invalid";
  return {
    state,
    ai,
    signer: active.signature_info?.common_name ?? active.signature_info?.issuer ?? null,
    timeStamped: !!active.signature_info?.time,
  };
}

/** Whose Content Credentials a file that came signed carries, by what reading them found. */
export const providerCredentials = (seen: CredentialsSeen): Credentials =>
  seen.state === "trusted" && seen.ai
    ? "provider"
    : seen.state === "invalid"
      ? "provider-invalid"
      : "provider-unrecognised";
