/**
 * The signer: a key file of this process or a key in a KMS, made once per key and certificate; in production it
 * proves itself against the trust list first. Also time-stamps and what the status pages say about the key.
 */
import { constants, createHash, createPrivateKey, sign as cryptoSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { chainGap } from "./chain-gap.js";
import {
  leafFitsKey,
  OkmsKeySource,
  pemCertificates,
  TransitKeySource,
  type KeyMaterial,
  type KeySource,
} from "./key-source.js";
import { generatorName } from "./names.js";
import { inspectCredentials } from "./provenance-inspect.js";
import { library, trustAnchors, trustSettings } from "./provenance-library.js";
import { signC2pa } from "./provenance-manifest.js";
import { c2pa, fail, sources } from "./provenance-state.js";
import type { C2pa, ContentCredentialsConfig, CredentialsSeen, Signing } from "./provenance-types.js";

/** The key in a KMS, where the settings name one (C2PA_KEY_SOURCE=transit or okms); null: the key is a file here (ADR 0298, ADR 0303). */
function keySource(config: ContentCredentialsConfig): KeySource | null {
  const t = config.contentCredentials.transit ?? null;
  const o = config.contentCredentials.okms ?? null;
  if (!t && !o) return null;
  const id = t
    ? `transit|${t.addr}|${t.mount}|${t.key}|${t.tokenFile}`
    : `okms|${o!.endpoint}|${o!.okmsId}|${o!.keyId}|${o!.chainFile}|${o!.clientCert}|${o!.tokenFile}|${o!.chainPem === undefined ? "" : createHash("sha256").update(`${o!.chainPem}|${o!.clientCertPem}|${o!.clientKeyPem}`).digest("hex")}`;
  if (!sources.has(id)) sources.set(id, t ? new TransitKeySource(t) : new OkmsKeySource(o!));
  return sources.get(id)!;
}

/** Room in the file for the signature: the chain and the signature itself. */
const reserveFor = (certs: Buffer[]): number => 4096 + certs.reduce((n, c) => n + c.length, 0);

/** The library and signer, once per key and certificate; null where C2PA isn't set up (no library, no certificate, or the KMS can't be asked). */
export async function signer(config: ContentCredentialsConfig): Promise<Signing | null> {
  const result = await signerResult(config);
  return "reason" in result ? null : result;
}

/** Resolves the cached signer or the failure of this configuration's own attempt. */
export async function signerResult(config: ContentCredentialsConfig): Promise<Signing | { reason: string }> {
  const c = config.contentCredentials;
  const mode = c.mode ?? "test";
  const compress = c.compress !== false;
  const stamps = `${c.tsaUrl ?? ""}|${compress}`;
  if (mode === "off") {
    c2pa.signing = null;
    c2pa.signingKey = "";
    return fail("Content Credentials are switched off (C2PA_MODE=off)");
  }
  const source = keySource(config);
  if (source) {
    // The key stays in the KMS. Which key and certificate sign now is asked each time (the source
    // remembers for a minute); a failure isn't kept, so a KMS that comes back signs again by itself.
    let material: KeyMaterial;
    try {
      if (!process.env.C2PA_LIBRARY_PATH) throw new Error("the C2PA library isn't set up on this server");
      material = await source.material();
    } catch (err) {
      c2pa.signing = null;
      c2pa.signingKey = "";
      return fail(`${source.name}: ${(err as Error).message}`);
    }
    const key = `${mode}|${material.version}|${stamps}`;
    if (c2pa.signing && key === c2pa.signingKey) return c2pa.signing;
    c2pa.signingKey = key;
    c2pa.lastError = null;
    const mine = ++c2pa.attempt;
    const made = (async (): Promise<Signing | { reason: string }> => {
      const lib = await library();
      if (!lib) return fail("the C2PA library doesn't load on this server");
      const s = stamping(lib, config, { alg: material.alg, certs: material.certs }, (data) =>
        source.sign(material, data),
      );
      return mode === "production" ? proven(s, config, mine, material.certs) : s;
    })();
    c2pa.signing = made;
    return c2pa.signing;
  }
  const key = `${mode}|${c.cert}|${c.key}|${c.alg}|${stamps}`;
  if (c2pa.signing && key === c2pa.signingKey) return c2pa.signing;
  c2pa.signingKey = key;
  c2pa.lastError = null;
  const mine = ++c2pa.attempt;
  const made = (async (): Promise<Signing | { reason: string }> => {
    if (!process.env.C2PA_LIBRARY_PATH) return fail("the C2PA library isn't set up on this server");
    const material = c.cert && c.key ? { cert: readFileSync(c.cert), key: readFileSync(c.key), alg: c.alg } : null;
    if (!material) return fail("no certificate");
    // The chain must be the key's: with another key's every manifest would be invalid.
    const certs = pemCertificates(material.cert.toString("latin1"));
    if (!certs[0] || !leafFitsKey(certs[0], material.key))
      return fail(`the first certificate in ${c.cert} isn't for the key in ${c.key} (the public keys differ)`);
    try {
      const lib = await library();
      if (!lib) return fail("the C2PA library doesn't load on this server");
      // With a time-stamp authority the key signs through the library's callback, which is the way
      // that fetches time-stamps (the library's own signer for key files can't reach one, ADR 0362).
      const own = c.tsaUrl ? keyFileSigner(material.key, material.alg) : null;
      if (c.tsaUrl && !own)
        console.warn(`Content Credentials: no time-stamps with a ${material.alg} key file (ADR 0362)`);
      const local = lib.LocalSigner.newSigner(material.cert, material.key, material.alg);
      const s: Signing = own
        ? stamping(lib, config, { alg: material.alg, certs }, own)
        : {
            lib,
            compress,
            trust: trustSettings(config),
            sign: async (builder, input, output) => void builder.sign(local, input, output),
          };
      return mode === "production" ? await proven(s, config, mine, certs) : s;
    } catch (err) {
      console.warn(`Content Credentials are off: ${(err as Error).message}`);
      return fail((err as Error).message);
    }
  })();
  c2pa.signing = made;
  return c2pa.signing;
}

/** One pixel, to sign and read back. */
const PROBE = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108020000009077" +
    "53de0000000c4944415408d763f8cfc0000003010100c9fe92ef0000000049454e44ae426082",
  "hex",
);

/**
 * In production the signer proves itself before it signs anything (C2PA guidance 6.2.3): it signs
 * one pixel and reads it back as a verifier would. Only a signature that reads as trusted, under a
 * certification authority on the trust list, lets it sign; a test certificate, an expired one or
 * one of another list doesn't, and the reason is kept for the status pages. A proof that couldn't
 * be made (the KMS didn't answer) isn't kept: the next file tries again.
 */
async function proven(s: Signing, config: ContentCredentialsConfig, mine: number, certs: Buffer[]) {
  let seen: CredentialsSeen | null;
  try {
    seen = await inspectCredentials(
      config,
      await signC2pa(s, PROBE, "image/png", { generator: "self-check", kind: "cover" }),
    );
  } catch (err) {
    // Forget this attempt, unless a newer one has taken its place meanwhile.
    if (c2pa.attempt === mine) {
      c2pa.signing = null;
      c2pa.signingKey = "";
    }
    return fail(`the signer could not prove itself: ${(err as Error).message}`);
  }
  if (seen?.state === "trusted" && config.contentCredentials.tsaUrl && !seen.timeStamped)
    return fail(
      "production mode: the signature carries no time-stamp although a time-stamp authority is set; nothing is signed",
    );
  if (seen?.state === "trusted") return s;
  const who = seen?.signer ? `the certificate of "${generatorName(seen.signer)}"` : "the certificate";
  const gap = seen?.state === "unrecognised" ? chainGap(certs, trustAnchors(config)) : null;
  if (gap) return fail(`production mode: ${gap}; nothing is signed with it`);
  return fail(
    seen?.state === "unrecognised"
      ? `production mode: ${who} isn't under a certification authority on the C2PA trust list; nothing is signed with it`
      : `production mode: a signature made with ${who} doesn't validate; nothing is signed with it`,
  );
}

/**
 * Time-stamps (ADR 0362): with C2PA_TSA_URL set, every signature carries an RFC 3161 time-stamp of
 * that authority, fetched by the library as it signs. It keeps a file valid after its certificate
 * has run out. Null: time-stamps are on, or none are asked for; a text where they are asked for
 * and can't be made.
 */
export const timeStampsNote = (config: ContentCredentialsConfig): string | null => {
  const c = config.contentCredentials;
  if (!c.tsaUrl)
    return (c.mode ?? "test") === "production"
      ? "no time-stamp authority is set (C2PA_TSA_URL): signatures stop validating when the certificate runs out"
      : null;
  return !keySource(config) && !/^(es|ps)(256|384|512)$|^ed25519$/.test(c.alg)
    ? `C2PA_TSA_URL is set, and a ${c.alg} key file can't be used with it: signatures carry no time-stamp`
    : null;
};

/** Signs with a key file in this process, in the form the library's callback signer asks for; null for an algorithm it isn't written for. */
function keyFileSigner(key: Buffer, alg: string): ((data: Buffer) => Promise<Buffer>) | null {
  const m = /^(es|ps)(256|384|512)$/.exec(alg);
  if (alg === "ed25519") return async (data) => cryptoSign(null, data, createPrivateKey(key));
  if (!m) return null;
  const hash = `sha${m[2]}`;
  // ECDSA as the two numbers one after the other (not DER); RSA with PSS and a salt as long as the hash.
  return m[1] === "es"
    ? async (data) => cryptoSign(hash, data, { key: createPrivateKey(key), dsaEncoding: "ieee-p1363" })
    : async (data) =>
        cryptoSign(hash, data, {
          key: createPrivateKey(key),
          padding: constants.RSA_PKCS1_PSS_PADDING,
          saltLength: constants.RSA_PSS_SALTLEN_DIGEST,
        });
}

/**
 * A signer over the library's callback: the signature comes from `sign` (a KMS, or a key file of
 * this process), the time-stamp from the authority in the settings. Outside production a
 * time-stamp authority that doesn't answer doesn't stop the signing: the file is signed without,
 * and the log says so. In production there is no signature without the time-stamp that was asked for.
 */
function stamping(
  lib: C2pa,
  config: ContentCredentialsConfig,
  material: { alg: string; certs: Buffer[] },
  sign: (data: Buffer) => Promise<Buffer>,
): Signing {
  const c = config.contentCredentials;
  const base = {
    alg: material.alg,
    certs: material.certs,
    reserveSize: reserveFor(material.certs) + (c.tsaUrl ? TIME_STAMP_ROOM : 0),
    directCoseHandling: false,
  };
  const plain = lib.CallbackSigner.newSigner(base as never, sign);
  const stamped = c.tsaUrl
    ? lib.CallbackSigner.newSigner(
        { ...base, tsaUrl: c.tsaUrl, ...(c.tsaHeaders?.length ? { tsaHeaders: c.tsaHeaders } : {}) } as never,
        sign,
      )
    : null;
  const production = (c.mode ?? "test") === "production";
  return {
    lib,
    compress: c.compress !== false,
    trust: trustSettings(config),
    sign: async (builder, input, output) => {
      if (!stamped) return void (await builder.signAsync(plain, input, output));
      try {
        await builder.signAsync(stamped, input, output);
      } catch (err) {
        if (production) throw err;
        console.warn(`Content Credentials: signed without a time-stamp (${(err as Error).message.slice(0, 200)})`);
        c2pa.timeStampsMissed += 1;
        await builder.signAsync(plain, input, output);
      }
    },
  };
}

/** Room in the file for a time-stamp token: the authority's signature and its certificate chain. */
const TIME_STAMP_ROOM = 12 * 1024;

/** How the key service protects the key (HSM or SOFTWARE), once it has been asked; null for a key file or a service that doesn't say. */
export const contentCredentialsKeyProtection = (config: ContentCredentialsConfig): string | null => {
  const source = keySource(config);
  return source instanceof OkmsKeySource ? source.protectionLevel() : null;
};

/** Where the key for Content Credentials is, for logs and the status pages. */
export const contentCredentialsKeySource = (config: ContentCredentialsConfig): string =>
  keySource(config)?.name ?? "a key file of this server";

/** Whether pictures and videos are signed with Content Credentials here (for the status pages). */
export const contentCredentialsOn = async (config: ContentCredentialsConfig): Promise<boolean> =>
  !!(await signer(config));
