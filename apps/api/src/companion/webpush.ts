import { createCipheriv, createECDH, hkdfSync, randomBytes, type ECDH } from "node:crypto";
import { SignJWT, importJWK, type JWK } from "jose";

/**
 * Web Push for the learning app's wake-ups (ADR 0386): the message encryption of RFC 8291 (aes128gcm,
 * RFC 8188) and the VAPID authorisation of RFC 8292. Small enough to keep here instead of a dependency.
 */

const b64u = (b: Buffer) => b.toString("base64url");
const fromB64u = (s: string) => Buffer.from(s, "base64url");

/** A message encrypted for one device: the body to POST and its headers' content encoding. */
export function encryptForDevice(
  payload: Buffer,
  device: { p256dh: string; auth: string },
  given?: ECDH,
  salt = randomBytes(16),
): Buffer {
  const uaPublic = fromB64u(device.p256dh);
  const authSecret = fromB64u(device.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4 || authSecret.length !== 16) throw new Error("bad push keys");
  // A fresh key per message (tests pass their own).
  const ephemeral = given ?? createECDH("prime256v1");
  if (!given) ephemeral.generateKeys();
  const asPublic = ephemeral.getPublicKey();
  const shared = ephemeral.computeSecret(uaPublic);
  // RFC 8291 §3.4: IKM from the shared secret and the device's auth secret.
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", shared, authSecret, keyInfo, 32));
  // RFC 8188 §2.2–2.3: content key and nonce from the salt.
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  // One record: the payload, then the last-record delimiter 0x02.
  const sealed = Buffer.concat([
    cipher.update(Buffer.concat([payload, Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  const header = Buffer.alloc(16 + 4 + 1);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, sealed]);
}

/** A new VAPID key pair: the private JWK (to seal) and the public key as the 65-byte point, base64url. */
export function newVapidKey(): { privateJwk: JWK; publicKey: string } {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const pub = ecdh.getPublicKey();
  return {
    privateJwk: {
      kty: "EC",
      crv: "P-256",
      d: b64u(ecdh.getPrivateKey()),
      x: b64u(pub.subarray(1, 33)),
      y: b64u(pub.subarray(33, 65)),
    },
    publicKey: b64u(pub),
  };
}

/** The Authorization header of RFC 8292 for this endpoint: a JWT for its origin, at most 12 hours. */
export async function vapidAuthorization(
  endpoint: string,
  key: { privateJwk: JWK; publicKey: string },
  subject: string,
  now = Date.now(),
): Promise<string> {
  const jwt = await new SignJWT({ aud: new URL(endpoint).origin, sub: subject })
    .setProtectedHeader({ alg: "ES256", typ: "JWT" })
    .setExpirationTime(Math.floor(now / 1000) + 12 * 3600)
    .sign(await importJWK(key.privateJwk, "ES256"));
  return `vapid t=${jwt}, k=${key.publicKey}`;
}
