// The relay's keys, the hybrid sealing of a session's credential to a node, and the one-time tickets.
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  decapsulate,
  diffieHellman,
  encapsulate,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
  type KeyObject,
} from "node:crypto";

/**
 * The relay's keys and tickets (ADR 0334; post-quantum since ADR 0610).
 *
 * - Each node has a hybrid key pair, X25519 and ML-KEM-768: the private keys stay in the node's
 *   settings (RELAY_NODE_KEY, `v2.<x25519>.<ml-kem>`), the public keys are registered. The API seals
 *   the provider's session secret to the node it picks: an ephemeral X25519 key and an ML-KEM
 *   encapsulation, both shared secrets through HKDF-SHA256 with the transcript, AES-256-GCM with the
 *   session id as associated data. Only that node can open it, only for that session's row, and a
 *   recording of it stays closed to a quantum computer as long as one of the two holds.
 * - `relay_nodes.public_key` (the console's table, at most 200 characters) holds the compact form
 *   `v2.<x25519>.<sha256 of the ml-kem key>`; the ML-KEM key itself is in `relay_node_kem_keys`
 *   under that hash. The full form joins both again and is checked against the hash.
 * - v1 (X25519 alone) is still opened, never written: a session sealed before the update.
 * - A ticket is `<session id>.<32 random bytes>`; the row keeps only the SHA-256 of the random part.
 *   The browser hands it to the node as its first message; the node takes the row once.
 */

const b64url = (b: Buffer) => b.toString("base64url");
const fromB64url = (s: string) => Buffer.from(s, "base64url");
const der = (k: KeyObject, kind: "private" | "public") =>
  kind === "private" ? k.export({ format: "der", type: "pkcs8" }) : k.export({ format: "der", type: "spki" });
const privateDer = (b: Buffer) => createPrivateKey({ key: b, format: "der", type: "pkcs8" });
const publicDer = (b: Buffer) => createPublicKey({ key: b, format: "der", type: "spki" });

/** A new node key pair (hybrid): RELAY_NODE_KEY, and its full public key. */
export function nodeKeyPair(): { privateKey: string; publicKey: string } {
  const x = generateKeyPairSync("x25519");
  const k = generateKeyPairSync("ml-kem-768");
  const privateKey = ["v2", b64url(der(x.privateKey, "private")), b64url(der(k.privateKey, "private"))].join(".");
  return { privateKey, publicKey: publicKeyOf(privateKey) };
}

interface NodePrivate {
  x25519: KeyObject;
  mlkem: KeyObject | null;
}

/** Reads RELAY_NODE_KEY: v2 (hybrid) or the older plain base64 X25519 key (v1, opens old seals only). */
function readPrivate(privateKey: string): NodePrivate {
  if (privateKey.startsWith("v2.")) {
    const [, x, k, rest] = privateKey.split(".");
    if (!x || !k || rest !== undefined) throw new Error("not a relay node key");
    return { x25519: privateDer(fromB64url(x)), mlkem: privateDer(fromB64url(k)) };
  }
  return { x25519: privateDer(Buffer.from(privateKey, "base64")), mlkem: null };
}

/** Whether RELAY_NODE_KEY is the hybrid one (v2); a v1 key can't receive new sessions. */
export const hybridNodeKey = (privateKey: string) => privateKey.startsWith("v2.");

/**
 * The full public key of a private one: `v2.<x25519 spki>.<ml-kem spki>` (base64url), or for a v1 key
 * the plain base64 X25519 key it always had.
 */
export function publicKeyOf(privateKey: string): string {
  const own = readPrivate(privateKey);
  const x = der(createPublicKey(own.x25519), "public");
  if (!own.mlkem) return x.toString("base64");
  return ["v2", b64url(x), b64url(der(createPublicKey(own.mlkem), "public"))].join(".");
}

const kemHash = (spki: Buffer) => b64url(createHash("sha256").update(spki).digest());

/**
 * What a node registers: the compact key for `relay_nodes.public_key` and, for a hybrid key, its
 * ML-KEM key with the hash it is found under (`relay_node_kem_keys`).
 */
export function registeredKey(publicKey: string): { compact: string; kem: { hash: string; key: string } | null } {
  if (!publicKey.startsWith("v2.")) return { compact: publicKey, kem: null };
  const [, x, k] = publicKey.split(".");
  if (!x || !k) throw new Error("not a relay node key");
  const hash = kemHash(fromB64url(k));
  return { compact: `v2.${x}.${hash}`, kem: { hash, key: k } };
}

/** The full public key from the compact one and the ML-KEM key found under its hash; throws when they don't match. */
export function fullKey(compact: string, kemKey: string | null): string {
  if (!compact.startsWith("v2.")) return compact;
  const [, x, hash] = compact.split(".");
  if (!x || !hash || !kemKey || kemHash(fromB64url(kemKey)) !== hash)
    throw new Error("the relay node's ML-KEM key is missing or isn't the one it registered");
  return `v2.${x}.${kemKey}`;
}

const INFO = "academy-relay/v1";
const INFO_V2 = "academy-relay/v2";

function derive(shared: Buffer, ephemeral: Buffer, context: string): Buffer {
  return Buffer.from(hkdfSync("sha256", shared, ephemeral, `${INFO}:${context}`, 32));
}

/**
 * The v2 key: HKDF-SHA256 over both shared secrets, salted with the transcript (the ephemeral key,
 * the ML-KEM ciphertext and the node's public key), for this context.
 */
function deriveV2(x: Buffer, k: Buffer, transcript: Buffer[], context: string): Buffer {
  const salt = createHash("sha256").update(Buffer.concat(transcript)).digest();
  return Buffer.from(hkdfSync("sha256", Buffer.concat([x, k]), salt, `${INFO_V2}:${context}`, 32));
}

/** AES-256-GCM with the context as associated data: the ciphertext with its tag. */
function encrypt(key: Buffer, iv: Buffer, plaintext: string, context: string): Buffer {
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context));
  return Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final(), cipher.getAuthTag()]);
}

function decrypt(key: Buffer, iv: Buffer, raw: Buffer, context: string): string {
  if (raw.length < 17) throw new Error("not a sealed relay credential");
  const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(raw.subarray(raw.length - 16));
  return Buffer.concat([decipher.update(raw.subarray(0, raw.length - 16)), decipher.final()]).toString("utf8");
}

/**
 * Seals `plaintext` to a node's full public key, bound to `context` (the session id). Always v2: a
 * node with a v1 key gets no new sessions until its key is the hybrid one.
 */
export function seal(publicKey: string, plaintext: string, context: string): string {
  const [v, x, k, rest] = publicKey.split(".");
  if (v !== "v2" || !x || !k || rest !== undefined)
    throw new Error("the relay node has no post-quantum key (RELAY_NODE_KEY v2): no session is sealed to it");
  const nodeX = publicDer(fromB64url(x));
  const nodeK = publicDer(fromB64url(k));
  if (nodeX.asymmetricKeyType !== "x25519" || nodeK.asymmetricKeyType !== "ml-kem-768")
    throw new Error("a relay node's key is X25519 with ML-KEM-768");
  const eph = generateKeyPairSync("x25519");
  const ephPublic = der(eph.publicKey, "public");
  const { sharedKey, ciphertext } = encapsulate(nodeK);
  const shared = diffieHellman({ privateKey: eph.privateKey, publicKey: nodeX });
  const key = deriveV2(shared, sharedKey, [ephPublic, ciphertext, Buffer.from(publicKey)], context);
  const iv = randomBytes(12);
  return ["v2", b64url(ephPublic), b64url(ciphertext), b64url(iv), b64url(encrypt(key, iv, plaintext, context))].join(
    ".",
  );
}

/** The longest sealed credential a `relay_sessions` row takes (migration 0382). */
export const RELAY_CREDENTIAL_MAX = 400_000;

/**
 * How long `seal` makes a plaintext of this many UTF-8 bytes: "v2.", the ephemeral key (44 bytes of
 * SPKI), the ML-KEM-768 ciphertext (1088), the IV (12) and the ciphertext with its tag (16), each
 * base64url without padding.
 */
export function sealedLength(plaintextBytes: number): number {
  const b64 = (n: number) => Math.ceil((n * 4) / 3);
  return 3 + b64(44) + 1 + b64(1088) + 1 + b64(12) + 1 + b64(plaintextBytes + 16);
}

/** Opens what `seal` made (v2, or v1 from before the update); throws when it was made for another key or context, or was changed. */
export function unseal(privateKey: string, sealed: string, context: string): string {
  const own = readPrivate(privateKey);
  const parts = sealed.split(".");
  if (parts[0] === "v1" && parts.length === 4) {
    const [, eph, iv, body] = parts as [string, string, string, string];
    const ephPublic = fromB64url(eph);
    const shared = diffieHellman({ privateKey: own.x25519, publicKey: publicDer(ephPublic) });
    return decrypt(derive(shared, ephPublic, context), fromB64url(iv), fromB64url(body), context);
  }
  if (parts[0] === "v2" && parts.length === 5 && own.mlkem) {
    const [, eph, ct, iv, body] = parts as [string, string, string, string, string];
    const ephPublic = fromB64url(eph);
    const ciphertext = fromB64url(ct);
    const shared = diffieHellman({ privateKey: own.x25519, publicKey: publicDer(ephPublic) });
    const sharedKey = decapsulate(own.mlkem, ciphertext);
    const key = deriveV2(shared, sharedKey, [ephPublic, ciphertext, Buffer.from(publicKeyOf(privateKey))], context);
    return decrypt(key, fromB64url(iv), fromB64url(body), context);
  }
  throw new Error("not a sealed relay credential");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SECRET = /^[A-Za-z0-9_-]{43}$/;

export const ticketHash = (secret: string) => createHash("sha256").update(secret).digest("hex");

/** A new ticket for a session: what the browser gets, and the hash the row keeps. */
export function newTicket(sessionId: string): { ticket: string; hash: string } {
  if (!UUID.test(sessionId)) throw new Error("a relay session id is a uuid");
  const secret = b64url(randomBytes(32));
  return { ticket: `${sessionId}.${secret}`, hash: ticketHash(secret) };
}

/** The session id and the hash to look for; null for anything that isn't a ticket. */
export function readTicket(ticket: unknown): { sessionId: string; hash: string } | null {
  if (typeof ticket !== "string" || ticket.length > 100) return null;
  const [sessionId, secret, rest] = ticket.split(".");
  if (rest !== undefined || !sessionId || !secret || !UUID.test(sessionId) || !SECRET.test(secret)) return null;
  return { sessionId, hash: ticketHash(secret) };
}

/** Constant-time comparison of two hex hashes. */
export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}
