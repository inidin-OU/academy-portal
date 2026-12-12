import {
  createCipheriv,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  fullKey,
  hybridNodeKey,
  newTicket,
  nodeKeyPair,
  publicKeyOf,
  readTicket,
  registeredKey,
  sameHash,
  seal,
  sealedLength,
  unseal,
} from "./crypto.js";
import { parseExtraHosts, upstreamAllowed } from "./providers.js";

/** A v1 seal as the code before ADR 0610 made it (X25519 alone), to the node's X25519 key. */
function sealV1(privateKey: string, plaintext: string, context: string): string {
  const x = createPrivateKey({
    key: Buffer.from(privateKey.split(".")[1]!, "base64url"),
    format: "der",
    type: "pkcs8",
  });
  const eph = generateKeyPairSync("x25519");
  const ephPublic = eph.publicKey.export({ format: "der", type: "spki" });
  const shared = diffieHellman({ privateKey: eph.privateKey, publicKey: createPublicKey(x) });
  const key = Buffer.from(hkdfSync("sha256", shared, ephPublic, `academy-relay/v1:${context}`, 32));
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return ["v1", ephPublic.toString("base64url"), iv.toString("base64url"), body.toString("base64url")].join(".");
}

describe("relay keys (ADR 0334, post-quantum since ADR 0610)", () => {
  it("seals a secret only the node's key opens, only for its session", () => {
    const node = nodeKeyPair();
    const other = nodeKeyPair();
    expect(hybridNodeKey(node.privateKey)).toBe(true);
    expect(publicKeyOf(node.privateKey)).toBe(node.publicKey);
    const id = randomUUID();
    const sealed = seal(node.publicKey, "ek_secret", id);
    // X25519 and ML-KEM-768 together: the ephemeral key, the encapsulation, the IV and the body.
    expect(sealed.split(".")).toHaveLength(5);
    expect(sealed.startsWith("v2.")).toBe(true);
    expect(sealed).not.toContain("ek_secret");
    expect(unseal(node.privateKey, sealed, id)).toBe("ek_secret");
    // Another node, another session's row, or a changed byte (in the body, or the ML-KEM ciphertext): refused.
    expect(() => unseal(other.privateKey, sealed, id)).toThrow();
    expect(() => unseal(node.privateKey, sealed, randomUUID())).toThrow();
    for (const at of [2, 4]) {
      const parts = sealed.split(".");
      const bytes = Buffer.from(parts[at]!, "base64url");
      bytes[0] = bytes[0]! ^ 1;
      parts[at] = bytes.toString("base64url");
      expect(() => unseal(node.privateKey, parts.join("."), id)).toThrow();
    }
    // Two seals of the same secret differ (fresh ephemeral key, encapsulation and nonce).
    expect(seal(node.publicKey, "ek_secret", id)).not.toBe(sealed);
  });

  it("still opens a v1 seal from before, but never seals to a key without ML-KEM", () => {
    const node = nodeKeyPair();
    const id = randomUUID();
    expect(unseal(node.privateKey, sealV1(node.privateKey, "old_secret", id), id)).toBe("old_secret");
    // An old node key (plain base64 X25519) opens its v1 seals and gets no v2 ones.
    const old = Buffer.from(node.privateKey.split(".")[1]!, "base64url").toString("base64");
    expect(hybridNodeKey(old)).toBe(false);
    expect(unseal(old, sealV1(node.privateKey, "old_secret", id), id)).toBe("old_secret");
    expect(() => seal(publicKeyOf(old), "ek_secret", id)).toThrow(/no post-quantum key/);
    expect(() => unseal(old, seal(node.publicKey, "ek_secret", id), id)).toThrow();
  });

  it("registers a compact key that fits relay_nodes and gives the full one back only with the right ML-KEM key", () => {
    const node = nodeKeyPair();
    const { compact, kem } = registeredKey(node.publicKey);
    expect(compact.length).toBeLessThanOrEqual(200);
    expect(compact.length).toBeGreaterThanOrEqual(40);
    expect(kem!.hash).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(fullKey(compact, kem!.key)).toBe(node.publicKey);
    expect(() => fullKey(compact, registeredKey(nodeKeyPair().publicKey).kem!.key)).toThrow(/ML-KEM key/);
    expect(() => fullKey(compact, null)).toThrow(/ML-KEM key/);
  });

  it("knows a sealed credential's length before sealing it", () => {
    const node = nodeKeyPair();
    for (const text of ["", "a", "ek_secret", "Grüße ".repeat(1000), "x".repeat(300_001)]) {
      expect(seal(node.publicKey, text, randomUUID()).length).toBe(sealedLength(Buffer.byteLength(text)));
    }
  });

  it("makes tickets the row knows only by hash, and reads nothing else", () => {
    const id = randomUUID();
    const { ticket, hash } = newTicket(id);
    expect(ticket.startsWith(`${id}.`)).toBe(true);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(ticket).not.toContain(hash);
    const read = readTicket(ticket)!;
    expect(read.sessionId).toBe(id);
    expect(sameHash(read.hash, hash)).toBe(true);
    // A changed secret is another hash; anything else isn't a ticket.
    const changed = ticket.slice(0, -1) + (ticket.endsWith("A") ? "B" : "A");
    expect(readTicket(changed)!.hash).not.toBe(hash);
    for (const bad of [
      "",
      "x",
      `${id}`,
      `${id}.short`,
      `not-a-uuid.${"a".repeat(43)}`,
      `${ticket}.more`,
      42,
      null,
      { ticket },
    ])
      expect(readTicket(bad)).toBeNull();
  });
});

describe("what a node may connect to (ADR 0334)", () => {
  it("opens only the provider's own host over wss", () => {
    expect(upstreamAllowed("openai", "wss://api.openai.com/v1/realtime?model=gpt-realtime")).toBe(true);
    expect(upstreamAllowed("mistral", "wss://api.mistral.ai/v1/audio/transcriptions/realtime?model=x")).toBe(true);
    // Another provider's host, another host, plain ws, credentials in the URL, not a URL.
    expect(upstreamAllowed("openai", "wss://api.mistral.ai/v1/realtime")).toBe(false);
    expect(upstreamAllowed("openai", "wss://api.openai.com.evil.test/v1/realtime")).toBe(false);
    expect(upstreamAllowed("openai", "wss://127.0.0.1:5432/")).toBe(false);
    expect(upstreamAllowed("openai", "ws://api.openai.com/v1/realtime")).toBe(false);
    expect(upstreamAllowed("openai", "wss://user:pw@api.openai.com/v1/realtime")).toBe(false);
    expect(upstreamAllowed("openai", "https://api.openai.com/v1/realtime")).toBe(false);
    expect(upstreamAllowed("openai", "not a url")).toBe(false);
    // An extra host the operator named for the node (e.g. a provider's EU endpoint), ws only when allowed.
    const extra = parseExtraHosts(
      "openai:EU.api.openai.com, mistral:127.0.0.1:9999, nobody:x.test, openai:bad/host, broken, constructor:x.test",
    );
    expect(extra).toEqual({ openai: ["eu.api.openai.com"], mistral: ["127.0.0.1:9999"] });
    expect(upstreamAllowed("openai", "wss://eu.api.openai.com/v1/realtime", extra)).toBe(true);
    // Added for one provider only.
    expect(upstreamAllowed("mistral", "wss://eu.api.openai.com/v1/realtime", extra)).toBe(false);
    expect(upstreamAllowed("mistral", "ws://127.0.0.1:9999/v1/realtime", extra)).toBe(false);
    expect(upstreamAllowed("mistral", "ws://127.0.0.1:9999/v1/realtime", extra, true)).toBe(true);
  });
});

describe("a live avatar's hosts (ADR 0335)", () => {
  it("opens LiveAvatar's API over https and its avatar servers below liveavatar.com, nothing else", () => {
    expect(upstreamAllowed("liveavatar", "https://api.liveavatar.com", {}, false, "http")).toBe(true);
    expect(upstreamAllowed("liveavatar", "http://api.liveavatar.com", {}, false, "http")).toBe(false);
    expect(upstreamAllowed("liveavatar", "wss://eu-1.media.liveavatar.com/v1/ws?token=x")).toBe(true);
    // Not a host below the domain: the domain's look-alikes, a port, another provider's host.
    expect(upstreamAllowed("liveavatar", "wss://liveavatar.com.evil.test/ws")).toBe(false);
    expect(upstreamAllowed("liveavatar", "wss://evilliveavatar.com/ws")).toBe(false);
    expect(upstreamAllowed("liveavatar", "wss://x.liveavatar.com:8443/ws")).toBe(false);
    expect(upstreamAllowed("openai", "wss://x.liveavatar.com/ws")).toBe(false);
    expect(upstreamAllowed("liveavatar", "wss://api.openai.com/v1/realtime")).toBe(false);
    // The operator may add a domain for LiveAvatar's servers.
    const extra = parseExtraHosts("liveavatar:*.avatars.example.eu, liveavatar:*.x, openai:*.bad/");
    expect(extra).toEqual({ liveavatar: ["*.avatars.example.eu"] });
    expect(upstreamAllowed("liveavatar", "wss://n1.avatars.example.eu/ws", extra)).toBe(true);
    expect(upstreamAllowed("liveavatar", "wss://avatars.example.eu/ws", extra)).toBe(false);
  });
});
