import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { createConnection, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import tls, { type TlsOptions } from "node:tls";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  applyPqTlsDefaults,
  checkGroup,
  DEFAULT_GROUPS,
  HYBRID_GROUP,
  MIN_VERSION,
  ownPeerTls,
  postgresTls,
  thirdPartyTls,
  watchGroup,
} from "./index.js";

// The handshakes themselves (ADR 0610): what a connection with the helper's options negotiates.
const dir = mkdtempSync(join(tmpdir(), "pq-tls-"));
const made = spawnSync(
  "openssl",
  [
    "req",
    "-x509",
    "-newkey",
    "ec",
    "-pkeyopt",
    "ec_paramgen_curve:P-256",
    "-nodes",
    "-days",
    "1",
    "-subj",
    "/CN=localhost",
    "-addext",
    "subjectAltName=DNS:localhost",
    "-keyout",
    "key.pem",
    "-out",
    "cert.pem",
  ],
  { cwd: dir, encoding: "utf8" },
);
const hasOpenssl = made.status === 0;
let key = "";
let cert = "";

beforeAll(() => {
  if (!hasOpenssl) return;
  key = readFileSync(join(dir, "key.pem"), "utf8");
  cert = readFileSync(join(dir, "cert.pem"), "utf8");
});

const servers: tls.Server[] = [];
afterAll(() => servers.forEach((s) => s.close()));

/** A server speaking what the options say; its port. */
async function serve(options: TlsOptions = {}): Promise<number> {
  const server = tls.createServer({ key, cert, ...options }, (s) => s.end("ok"));
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return (server.address() as AddressInfo).port;
}

/** Connects with the client options; the protocol and the group, or the error's code. */
function handshake(port: number, options: tls.ConnectionOptions): Promise<string> {
  return new Promise((done) => {
    const s = tls.connect({ host: "127.0.0.1", servername: "localhost", port, ca: cert, ...options }, () => {
      done(`${s.getProtocol()} ${(s.getEphemeralKeyInfo() as { name?: string } | null)?.name}`);
      s.end();
    });
    s.once("error", (e: NodeJS.ErrnoException) => done(e.code ?? "no code"));
  });
}

describe("the options", () => {
  it("carry TLS 1.3 and the groups for each kind of peer", () => {
    expect(ownPeerTls({ ca: "x" })).toEqual({ ca: "x", minVersion: "TLSv1.3", ecdhCurve: "X25519MLKEM768" });
    expect(thirdPartyTls()).toEqual({ minVersion: "TLSv1.3", ecdhCurve: "X25519MLKEM768:X25519:P-256:P-384" });
    expect(postgresTls().ecdhCurve).toBe("X25519MLKEM768:X25519");
  });
});

describe.skipIf(!hasOpenssl)("the handshake", () => {
  it("negotiates X25519MLKEM768 with our own peers and third parties alike", async () => {
    const port = await serve();
    expect(await handshake(port, ownPeerTls())).toBe(`TLSv1.3 ${HYBRID_GROUP}`);
    expect(await handshake(port, thirdPartyTls())).toBe(`TLSv1.3 ${HYBRID_GROUP}`);
    expect(await handshake(port, postgresTls())).toBe(`TLSv1.3 ${HYBRID_GROUP}`);
  });

  it("lets a third party fall back to X25519, never our own peers", async () => {
    const port = await serve({ ecdhCurve: "X25519" });
    expect(await handshake(port, thirdPartyTls())).toBe("TLSv1.3 X25519");
    // own words: OpenSSL and socket error codes (err.code), not message text
    expect(await handshake(port, ownPeerTls())).toMatch(/HANDSHAKE_FAILURE|ECONNRESET/);
  });

  it("refuses TLS 1.2", async () => {
    // A test server may speak an old version; the check of scripts/tls-check.mjs leaves tests out.
    const port = await serve({ maxVersion: "TLSv1.2" });
    // own words: OpenSSL and socket error codes (err.code), not message text
    expect(await handshake(port, thirdPartyTls())).toMatch(/PROTOCOL_VERSION|ECONNRESET|UNSUPPORTED_PROTOCOL/);
  });

  it("logs a fallback with its host, once, also on an upgraded socket", async () => {
    const warned: string[] = [];
    applyPqTlsDefaults((host, group) => warned.push(`${host} ${group}`));
    expect(tls.DEFAULT_MIN_VERSION).toBe(MIN_VERSION);
    expect(tls.DEFAULT_ECDH_CURVE).toBe(DEFAULT_GROUPS);
    const x25519 = await serve({ ecdhCurve: "X25519" });
    // A connection a library opens with the process's defaults: watched through net's channel.
    expect(await handshake(x25519, {})).toBe("TLSv1.3 X25519");
    expect(await handshake(x25519, {})).toBe("TLSv1.3 X25519");
    await new Promise((r) => setImmediate(r));
    expect(warned).toEqual(["localhost X25519"]);
    // A caller that destroys the socket in its own connect callback: the group is read before that.
    await new Promise<void>((done) => {
      const s = tls.connect(
        { host: "127.0.0.1", port: x25519, servername: "quick.example.test", rejectUnauthorized: false },
        () => {
          s.destroy();
          done();
        },
      );
    });
    expect(warned).toEqual(["localhost X25519", "quick.example.test X25519"]);
    warned.splice(1);
    // A socket upgraded with tls.connect({ socket }) (STARTTLS, a proxy's tunnel): watchGroup.
    const raw = createConnection({ host: "127.0.0.1", port: x25519 });
    await new Promise((r) => raw.once("connect", r));
    const upgraded = watchGroup(
      tls.connect(thirdPartyTls({ socket: raw, servername: "localhost", ca: cert })),
      "mail.example.test",
    );
    await new Promise((r) => upgraded.once("secureConnect", r));
    upgraded.end();
    expect(warned).toEqual(["localhost X25519", "mail.example.test X25519"]);
    // The hybrid is never reported.
    const hybrid = await serve();
    expect(await handshake(hybrid, {})).toBe(`TLSv1.3 ${HYBRID_GROUP}`);
    await new Promise((r) => setImmediate(r));
    expect(warned).toHaveLength(2);
    expect(() => checkGroup(upgraded, "again.example.test")).not.toThrow();
  });
});

// Microsoft (sign-in, Graph, SharePoint, Azure AI, Teams), OVHcloud's KMS (C2PA signing) and Europe PMC offer only
// the NIST curves: without them the handshake fails or the connection is reset (outage of 11.12.2026).
describe("the third parties' groups", () => {
  it("keep P-256 and P-384 after the hybrid, for hosts that offer only the NIST curves", () => {
    const groups = thirdPartyTls().ecdhCurve.split(":");
    expect(groups[0]).toBe("X25519MLKEM768");
    expect(groups).toEqual(expect.arrayContaining(["P-256", "P-384"]));
  });
});
