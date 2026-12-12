/*
 * A stand-in for the lab node's deploy/lab-cert.mjs (Academy-lab-node, ADR 0008 there; ADR 0624 here): the node
 * makes its dispatch certificate with its own Node, ML-DSA-65 since post-quantum stage 3. The same DER, typed, for the
 * API's tests of what it pins.
 */
import { generateKeyPairSync, randomBytes, sign, X509Certificate } from "node:crypto";

/** One DER element: its tag, its length and its content. */
function der(tag: number, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  const bytes: number[] = [];
  for (let v = body.length; v > 0; v = Math.floor(v / 256)) bytes.unshift(v % 256);
  const len = body.length < 0x80 ? Buffer.from([body.length]) : Buffer.from([0x80 | bytes.length, ...bytes]);
  return Buffer.concat([Buffer.from([tag]), len, body]);
}

const seq = (...parts: Buffer[]) => der(0x30, ...parts);

/** An object identifier from its dotted form. */
function oid(dotted: string): Buffer {
  const [a = 0, b = 0, ...rest] = dotted.split(".").map(Number);
  const out = [40 * a + b];
  for (const v of rest) {
    const groups = [v & 0x7f];
    for (let x = Math.floor(v / 128); x > 0; x = Math.floor(x / 128)) groups.unshift((x & 0x7f) | 0x80);
    out.push(...groups);
  }
  return der(0x06, Buffer.from(out));
}

const utc = (d: Date) => der(0x17, Buffer.from(`${d.toISOString().replace(/[-:T]/g, "").slice(2, 14)}Z`));
const name = (cn: string) => seq(der(0x31, seq(oid("2.5.4.3"), der(0x0c, Buffer.from(cn)))));
const ext = (id: string, critical: boolean, value: Buffer) =>
  seq(oid(id), ...(critical ? [Buffer.from([0x01, 0x01, 0xff])] : []), der(0x04, value));

/** An ML-DSA-65 key and a self-signed certificate for one IPv4 address, not a CA, valid `days` days from now. */
export function mlDsaNodeCert(address: string, days = 90): { cert: string; key: string } {
  const { publicKey, privateKey } = generateKeyPairSync("ml-dsa-65");
  const alg = seq(oid("2.16.840.1.101.3.4.3.18"));
  const serial = randomBytes(16);
  serial[0] = (serial[0]! & 0x7f) | 0x40;
  const now = Date.now();
  const tbs = seq(
    der(0xa0, der(0x02, Buffer.from([0x02]))),
    der(0x02, serial),
    alg,
    name(address),
    seq(utc(new Date(now - 60_000)), utc(new Date(now + days * 86_400_000))),
    name(address),
    publicKey.export({ type: "spki", format: "der" }),
    der(
      0xa3,
      seq(
        ext("2.5.29.17", false, seq(der(0x87, Buffer.from(address.split(".").map(Number))))),
        ext("2.5.29.19", true, seq()),
        ext("2.5.29.15", true, der(0x03, Buffer.from([0x07, 0x80]))),
        ext("2.5.29.37", false, seq(oid("1.3.6.1.5.5.7.3.1"), oid("1.3.6.1.5.5.7.3.2"))),
      ),
    ),
  );
  const body = seq(tbs, alg, der(0x03, Buffer.from([0]), sign(null, tbs, privateKey)));
  const cert = `-----BEGIN CERTIFICATE-----\n${body
    .toString("base64")
    .match(/.{1,64}/g)!
    .join("\n")}\n-----END CERTIFICATE-----\n`;
  if (!new X509Certificate(cert).verify(publicKey)) throw new Error("the stand-in's certificate doesn't check");
  return { cert, key: privateKey.export({ type: "pkcs8", format: "pem" }) as string };
}
