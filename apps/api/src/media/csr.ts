import { createPublicKey } from "node:crypto";

/**
 * A certificate request (PKCS#10, RFC 2986) for a key that stays in a KMS (ADR 0308): the request
 * names the subject and carries the key's public part, and is signed by the key itself, through
 * whatever can have bytes signed with it. A certification authority issues the certificate from
 * it; the private key never has to exist outside the KMS. Only EC keys on P-256, P-384 and P-521,
 * signed with ECDSA and the SHA-2 of the curve's size, as Content Credentials are.
 */

export interface CsrSubject {
  /** Two letters, e.g. "EE". */
  country: string;
  /** The legal name, exactly as the CA will validate it. */
  organization: string;
  /** What the certificate is for, e.g. the product's name. */
  commonName: string;
  organizationalUnit?: string;
  locality?: string;
  state?: string;
}

const CURVES: Record<string, { size: number; signature: number[] }> = {
  // ecdsa-with-SHA256, -SHA384, -SHA512
  "P-256": { size: 32, signature: [1, 2, 840, 10045, 4, 3, 2] },
  "P-384": { size: 48, signature: [1, 2, 840, 10045, 4, 3, 3] },
  "P-521": { size: 66, signature: [1, 2, 840, 10045, 4, 3, 4] },
};

function length(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n]);
  const bytes: number[] = [];
  for (let v = n; v > 0; v >>= 8) bytes.unshift(v & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
const tlv = (tag: number, ...content: Buffer[]): Buffer => {
  const body = Buffer.concat(content);
  return Buffer.concat([Buffer.from([tag]), length(body.length), body]);
};
const sequence = (...content: Buffer[]) => tlv(0x30, ...content);
function oid(arcs: number[]): Buffer {
  const out: number[] = [arcs[0]! * 40 + arcs[1]!];
  for (const arc of arcs.slice(2)) {
    const part = [arc & 0x7f];
    for (let v = arc >> 7; v > 0; v >>= 7) part.unshift((v & 0x7f) | 0x80);
    out.push(...part);
  }
  return tlv(0x06, Buffer.from(out));
}
/** A positive INTEGER from unsigned big-endian bytes. */
function integer(bytes: Buffer): Buffer {
  let v = bytes;
  while (v.length > 1 && v[0] === 0) v = v.subarray(1);
  return tlv(0x02, v[0]! & 0x80 ? Buffer.concat([Buffer.from([0]), v]) : v);
}

const PRINTABLE = /^[A-Za-z0-9 '()+,./:=?-]*$/;
/** One part of the subject's name: SET { SEQUENCE { type, value } }. */
function attribute(type: number[], value: string, printable = false): Buffer {
  const text = value.normalize("NFC").trim();
  if (!text || text.length > 64) throw new Error("a part of the subject is empty or longer than 64 characters");
  if (printable && !PRINTABLE.test(text)) throw new Error(`"${text}" has characters a country code can't have`);
  return tlv(
    0x31,
    sequence(oid(type), printable ? tlv(0x13, Buffer.from(text, "latin1")) : tlv(0x0c, Buffer.from(text, "utf8"))),
  );
}

/** The subject as an X.501 name, in the usual order from the country down to the common name. */
function name(subject: CsrSubject): Buffer {
  if (!/^[A-Z]{2}$/.test(subject.country)) throw new Error("the country is two capital letters, e.g. EE");
  return sequence(
    attribute([2, 5, 4, 6], subject.country, true),
    ...(subject.state ? [attribute([2, 5, 4, 8], subject.state)] : []),
    ...(subject.locality ? [attribute([2, 5, 4, 7], subject.locality)] : []),
    attribute([2, 5, 4, 10], subject.organization),
    ...(subject.organizationalUnit ? [attribute([2, 5, 4, 11], subject.organizationalUnit)] : []),
    attribute([2, 5, 4, 3], subject.commonName),
  );
}

/** The DER pieces a certificate is built from too (media/test-chain.ts). */
export const DER = { sequence, tlv, oid, integer, name };

/**
 * The request as PEM. `key` is the public part as the KMS gives it; `sign` returns r and s over the
 * bytes it is handed (the key source hashes them and has the digest signed in the KMS).
 */
export async function certificateRequest(
  subject: CsrSubject,
  key: { curve: string; x: string; y: string },
  sign: (data: Buffer) => Promise<Buffer>,
): Promise<string> {
  const curve = CURVES[key.curve];
  if (!curve) throw new Error(`no certificate request for a key on ${key.curve}`);
  const spki = createPublicKey({ key: { kty: "EC", crv: key.curve, x: key.x, y: key.y }, format: "jwk" }).export({
    type: "spki",
    format: "der",
  });
  // version 0, the subject, the public key, and no attributes.
  const info = sequence(integer(Buffer.from([0])), name(subject), spki, tlv(0xa0));
  const raw = await sign(info);
  if (raw.length !== curve.size * 2) throw new Error("the signature isn't r and s of the curve's size");
  const signature = sequence(integer(raw.subarray(0, curve.size)), integer(raw.subarray(curve.size)));
  const request = sequence(info, sequence(oid(curve.signature)), tlv(0x03, Buffer.from([0]), signature));
  const lines = request
    .toString("base64")
    .match(/.{1,64}/g)!
    .join("\n");
  return `-----BEGIN CERTIFICATE REQUEST-----\n${lines}\n-----END CERTIFICATE REQUEST-----\n`;
}
