import {
  createHash,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign as cryptoSign,
  type KeyObject,
} from "node:crypto";
import { DER } from "./csr.js";

/**
 * A test certificate chain for a key that stays in a key service (ADR 0364): a certification
 * authority made here for the occasion, and under it a signing certificate for the key's public
 * part, with the key usages of the C2PA certificate policy. It lets the whole way of signing be
 * tried out (key service, time-stamps, the files themselves) before a real certificate is bought.
 * The authority's private key is thrown away once the two certificates exist, so nothing else can
 * ever be issued under it; verifiers call the signer untrusted, which is what a test should look like.
 */

const { sequence, tlv, oid, integer, name } = DER;
const ECDSA_SHA256 = [1, 2, 840, 10045, 4, 3, 2];

const utcTime = (d: Date) => tlv(0x17, Buffer.from(`${d.toISOString().replace(/[-:T]/g, "").slice(2, 14)}Z`, "latin1"));
const bool = (v: boolean) => tlv(0x01, Buffer.from([v ? 0xff : 0]));
const octets = (b: Buffer) => tlv(0x04, b);
/** One extension: its id, whether a verifier has to understand it, and its value. */
const extension = (id: number[], critical: boolean, value: Buffer) =>
  sequence(oid(id), ...(critical ? [bool(true)] : []), octets(value));

/** r and s as the ASN.1 SEQUENCE a certificate carries. */
function derSignature(raw: Buffer): Buffer {
  const half = raw.length / 2;
  return sequence(integer(raw.subarray(0, half)), integer(raw.subarray(half)));
}

/** A key identifier for a public key: a SHA-1 over it (any value that is the key's own will do, RFC 5280 4.2.1.2). */
const keyId = (spki: Buffer): Buffer => createHash("sha1").update(spki).digest();

function certificate(opts: {
  issuer: Buffer;
  subject: Buffer;
  spki: Buffer;
  notBefore: Date;
  notAfter: Date;
  extensions: Buffer[];
  signer: KeyObject;
}): string {
  const tbs = sequence(
    tlv(0xa0, integer(Buffer.from([2]))),
    // A positive serial of 16 random bytes.
    integer(Buffer.concat([Buffer.from([0x01]), randomBytes(15)])),
    sequence(oid(ECDSA_SHA256)),
    opts.issuer,
    sequence(utcTime(opts.notBefore), utcTime(opts.notAfter)),
    opts.subject,
    opts.spki,
    tlv(0xa3, sequence(...opts.extensions)),
  );
  const raw = cryptoSign("sha256", tbs, { key: opts.signer, dsaEncoding: "ieee-p1363" });
  const der = sequence(tbs, sequence(oid(ECDSA_SHA256)), tlv(0x03, Buffer.from([0]), derSignature(raw)));
  return `-----BEGIN CERTIFICATE-----\n${der
    .toString("base64")
    .match(/.{1,64}/g)!
    .join("\n")}\n-----END CERTIFICATE-----\n`;
}

/**
 * The chain as PEM, the signing certificate first, then the test authority. `key` is the public
 * part as the key service gives it; `product` goes into the names, so a verifier shows what it is.
 */
export function testChainFor(
  key: { curve: string; x: string; y: string },
  product: string,
  days = 90,
  now = new Date(),
): string {
  const label =
    product
      .replace(/[^A-Za-z0-9 ._-]/g, " ")
      .replace(/ {2,}/g, " ")
      .trim()
      .slice(0, 40) || "Academy";
  const spki = createPublicKey({ key: { kty: "EC", crv: key.curve, x: key.x, y: key.y }, format: "jwk" }).export({
    type: "spki",
    format: "der",
  });
  const authority = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const authoritySpki = authority.publicKey.export({ type: "spki", format: "der" });
  const authorityName = name({
    country: "XX",
    organization: `${label} (test only)`,
    commonName: `${label} test authority (tests only)`,
  });
  const notBefore = new Date(now.getTime() - 5 * 60_000);
  const notAfter = new Date(now.getTime() + days * 86_400_000);
  const authorityId = keyId(authoritySpki);
  const root = certificate({
    issuer: authorityName,
    subject: authorityName,
    spki: authoritySpki,
    notBefore,
    notAfter,
    signer: authority.privateKey,
    extensions: [
      extension([2, 5, 29, 19], true, sequence(bool(true))),
      // keyCertSign and cRLSign.
      extension([2, 5, 29, 15], true, tlv(0x03, Buffer.from([1, 0x06]))),
      extension([2, 5, 29, 14], false, octets(authorityId)),
    ],
  });
  const leaf = certificate({
    issuer: authorityName,
    subject: name({
      country: "XX",
      organization: `${label} (test only)`,
      commonName: `${label} test signer (tests only)`,
    }),
    spki,
    notBefore,
    notAfter,
    signer: authority.privateKey,
    extensions: [
      extension([2, 5, 29, 19], true, sequence()),
      // digitalSignature.
      extension([2, 5, 29, 15], true, tlv(0x03, Buffer.from([7, 0x80]))),
      // C2PA claim signing, with document signing (the C2PA certificate policy's pair).
      extension(
        [2, 5, 29, 37],
        true,
        sequence(oid([1, 3, 6, 1, 4, 1, 62558, 2, 1]), oid([1, 3, 6, 1, 5, 5, 7, 3, 36])),
      ),
      extension([2, 5, 29, 14], false, octets(keyId(spki))),
      extension([2, 5, 29, 35], false, sequence(tlv(0x80, authorityId))),
    ],
  });
  return leaf + root;
}
