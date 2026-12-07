import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { newTicket, nodeKeyPair, publicKeyOf, readTicket, sameHash, seal, sealedLength, unseal } from "./crypto.js";
import { parseExtraHosts, upstreamAllowed } from "./providers.js";

describe("relay keys (ADR 0334)", () => {
  it("seals a secret only the node's key opens, only for its session", () => {
    const node = nodeKeyPair();
    const other = nodeKeyPair();
    expect(publicKeyOf(node.privateKey)).toBe(node.publicKey);
    const id = randomUUID();
    const sealed = seal(node.publicKey, "ek_secret", id);
    expect(sealed).not.toContain("ek_secret");
    expect(unseal(node.privateKey, sealed, id)).toBe("ek_secret");
    // Another node, another session's row, or a changed byte: refused.
    expect(() => unseal(other.privateKey, sealed, id)).toThrow();
    expect(() => unseal(node.privateKey, sealed, randomUUID())).toThrow();
    const parts = sealed.split(".");
    const body = Buffer.from(parts[3]!, "base64url");
    body[0] = body[0]! ^ 1;
    expect(() =>
      unseal(node.privateKey, [parts[0], parts[1], parts[2], body.toString("base64url")].join("."), id),
    ).toThrow();
    // Two seals of the same secret differ (fresh ephemeral key and nonce).
    expect(seal(node.publicKey, "ek_secret", id)).not.toBe(sealed);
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
