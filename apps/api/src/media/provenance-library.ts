/**
 * The C2PA library, loaded where its native part is set up, and who it trusts: the kinds of file it signs and reads,
 * the key usages a signer may carry, and the trust lists for signers and time-stamp authorities.
 */
import { readFileSync } from "node:fs";
import { C2PA_TRUST_LIST, C2PA_TRUST_LIST_SOURCE, C2PA_TSA_TRUST_LIST } from "./c2pa-trust-list.js";
import { anchors, c2pa } from "./provenance-state.js";
import type { C2pa, ContentCredentialsConfig, TrustSettings } from "./provenance-types.js";

/** The C2PA library, where its checked native part is set up (C2PA_LIBRARY_PATH); null elsewhere. */
export function library(): Promise<C2pa | null> {
  const path = process.env.C2PA_LIBRARY_PATH;
  if (c2pa.loaded && path === c2pa.loadedFrom) return c2pa.loaded;
  c2pa.loadedFrom = path;
  c2pa.loaded = path
    ? import("@contentauth/c2pa-node").catch((err: Error) => {
        console.warn(`The C2PA library doesn't load: ${err.message}`);
        return null;
      })
    : Promise.resolve(null);
  return c2pa.loaded;
}

/**
 * What the platform signs: the generate formats of its conformance record. WebP is recognised but
 * made nowhere, so it isn't signed. PDF since ADR 0362. MPEG-4 audio is read but not signed: the
 * record lists it under validate only, so cuts of sound recordings are made as MP3 (ADR 0426).
 */
export const C2PA_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "video/mp4",
  "audio/mpeg",
  "audio/wav",
  "application/pdf",
]);
/** What the platform reads Content Credentials of: what it signs, and MPEG-4 audio (validate, ADR 0385). */
export const C2PA_READ = new Set([...C2PA_TYPES, "audio/mp4"]);

/**
 * The extended key usages a claim signing certificate may carry, one OID per line: email protection,
 * document signing, time stamping, OCSP signing, Microsoft C2PA signing and C2PA claim signing (the
 * list the C2PA conformance tool uses). Said outright, because the
 * library, left to itself, refuses document signing, which the C2PA certificate policy allows next
 * to claim signing (and the conformance tool's test certificate carries alone).
 */
const C2PA_EKUS = [
  "1.3.6.1.5.5.7.3.4",
  "1.3.6.1.5.5.7.3.36",
  "1.3.6.1.5.5.7.3.8",
  "1.3.6.1.5.5.7.3.9",
  "1.3.6.1.4.1.311.76.59.1.9",
  "1.3.6.1.4.1.62558.2.1",
].join("\n");

/** The trust anchors as PEM: the C2PA trust list that ships with the portal, or the file C2PA_TRUST_ANCHORS names. */
export function trustAnchors(config: ContentCredentialsConfig): string {
  const file = config.contentCredentials.trustAnchors ?? null;
  if (!anchors.has(file)) anchors.set(file, file ? readFileSync(file, "utf8") : C2PA_TRUST_LIST);
  return anchors.get(file)!;
}

/**
 * Who counts as trusted, the way C2PA's own tools ask the library (ADR 0417): claim signers under
 * the C2PA trust list (or the file C2PA_TRUST_ANCHORS names), time-stamps from the authorities on
 * the C2PA's list of time-stamp authorities. A signer whose certificate has since expired is still
 * trusted where a trusted time-stamp shows it signed in time.
 */
export function trustSettings(config: ContentCredentialsConfig): TrustSettings {
  return {
    trust_config: C2PA_EKUS,
    anchors: [
      {
        trust_kind: "manifest",
        trust_uri: config.contentCredentials.trustAnchors
          ? "file:c2pa-trust-anchors"
          : `c2pa-trust-list@${C2PA_TRUST_LIST_SOURCE}`,
        trust_anchors: trustAnchors(config),
      },
      {
        trust_kind: "tsa",
        trust_uri: `c2pa-tsa-trust-list@${C2PA_TRUST_LIST_SOURCE}`,
        trust_anchors: C2PA_TSA_TRUST_LIST,
      },
    ],
  };
}
