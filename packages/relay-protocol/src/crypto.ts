import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

/**
 * The relay's keys and tickets (ADR 0334).
 *
 * - Each node has an X25519 key pair: the private key stays in the node's settings
 *   (RELAY_NODE_KEY), the public key is in `relay_nodes`. The API seals the provider's short-lived
 *   session secret to the node it picks (an ephemeral key, HKDF-SHA256, AES-256-GCM with the
 *   session id as associated data): only that node can open it, and only for that session's row.
 * - A ticket is `<session id>.<32 random bytes>`; the row keeps only the SHA-256 of the random part.
 *   The browser hands it to the node as its first message; the node takes the row once.
 */

const b64url = (b: Buffer) => b.toString("base64url");
const fromB64url = (s: string) => Buffer.from(s, "base64url");

/** A new node key pair: base64 DER (private PKCS#8, public SPKI). */
export function nodeKeyPair(): { privateKey: string; publicKey: string } {
  const { privateKey, publicKey } = generateKeyPairSync("x25519");
  return {
    privateKey: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"),
    publicKey: publicKey.export({ format: "der", type: "spki" }).toString("base64"),
  };
}

/** The public key of a private one (a node registers it). */
export function publicKeyOf(privateKey: string): string {
  return createPublicKey(createPrivateKey({ key: Buffer.from(privateKey, "base64"), format: "der", type: "pkcs8" }))
    .export({ format: "der", type: "spki" })
    .toString("base64");
}

const INFO = "academy-relay/v1";

function derive(shared: Buffer, ephemeral: Buffer, context: string): Buffer {
  return Buffer.from(hkdfSync("sha256", shared, ephemeral, `${INFO}:${context}`, 32));
}

/** Seals `plaintext` to a node's public key, bound to `context` (the session id). */
export function seal(publicKey: string, plaintext: string, context: string): string {
  const node = createPublicKey({ key: Buffer.from(publicKey, "base64"), format: "der", type: "spki" });
  if (node.asymmetricKeyType !== "x25519") throw new Error("a relay node's key is an X25519 key");
  const eph = generateKeyPairSync("x25519");
  const ephPublic = eph.publicKey.export({ format: "der", type: "spki" });
  const key = derive(diffieHellman({ privateKey: eph.privateKey, publicKey: node }), ephPublic, context);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return ["v1", b64url(ephPublic), b64url(iv), b64url(body)].join(".");
}

/** The longest sealed credential a `relay_sessions` row takes (migration 0382). */
export const RELAY_CREDENTIAL_MAX = 400_000;

/**
 * How long `seal` makes a plaintext of this many UTF-8 bytes: "v1.", the ephemeral key (44 bytes
 * of SPKI), the IV (12) and the ciphertext with its tag (16), each base64url without padding.
 */
export function sealedLength(plaintextBytes: number): number {
  const b64 = (n: number) => Math.ceil((n * 4) / 3);
  return 3 + b64(44) + 1 + b64(12) + 1 + b64(plaintextBytes + 16);
}

/** Opens what `seal` made; throws when it was made for another key or context, or was changed. */
export function unseal(privateKey: string, sealed: string, context: string): string {
  const [v, eph, iv, body] = sealed.split(".");
  if (v !== "v1" || !eph || !iv || !body) throw new Error("not a sealed relay credential");
  const ephPublic = fromB64url(eph);
  const own = createPrivateKey({ key: Buffer.from(privateKey, "base64"), format: "der", type: "pkcs8" });
  const shared = diffieHellman({
    privateKey: own,
    publicKey: createPublicKey({ key: ephPublic, format: "der", type: "spki" }),
  });
  const raw = fromB64url(body);
  if (raw.length < 17) throw new Error("not a sealed relay credential");
  const decipher = createDecipheriv("aes-256-gcm", derive(shared, ephPublic, context), fromB64url(iv), {
    authTagLength: 16,
  });
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(raw.subarray(raw.length - 16));
  return Buffer.concat([decipher.update(raw.subarray(0, raw.length - 16)), decipher.final()]).toString("utf8");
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
