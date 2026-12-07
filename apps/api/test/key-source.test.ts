import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pemCertificates, TransitKeySource } from "../src/media/key-source.js";
import {
  contentCredentialsError,
  contentCredentialsKeySource,
  inspectCredentials,
  markAiMedia,
  resetContentCredentials,
} from "../src/media/provenance.js";
import { PROFILE_C2PA_CHAIN, PROFILE_C2PA_KEY, PROFILE_C2PA_SIGNER, TEST_C2PA_CHAIN } from "./fixtures/c2pa-test-ca.js";
import { fakeTransit, type FakeTransit } from "./fixtures/fake-transit.js";

/**
 * The key for Content Credentials in a KMS (ADR 0298): the signer sends a digest to the transit
 * engine and gets the signature back; the key is never in the signing process.
 */

function png(): Buffer {
  const crc = (b: Buffer) => {
    let c = -1;
    for (const x of b) {
      c ^= x;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return (c ^ -1) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const t = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const l = Buffer.alloc(4);
    l.writeUInt32BE(data.length);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(t));
    return Buffer.concat([l, t, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(4, 0);
  ihdr.writeUInt32BE(4, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rows = Buffer.concat(Array.from({ length: 4 }, () => Buffer.from([0, ...Array(4).fill([30, 58, 138]).flat()])));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const dir = mkdtempSync(join(tmpdir(), "c2pa-kms-"));
const tokenFile = join(dir, "token");
writeFileSync(tokenFile, "s.signer-token\n");
writeFileSync(
  join(dir, "anchors.pem"),
  PROFILE_C2PA_CHAIN.slice(PROFILE_C2PA_CHAIN.indexOf("-----BEGIN CERTIFICATE-----", 10)),
);

let kms: FakeTransit;
beforeAll(async () => {
  kms = await fakeTransit({ keyPem: PROFILE_C2PA_KEY, chain: PROFILE_C2PA_CHAIN, token: "s.signer-token" });
});
afterAll(async () => {
  resetContentCredentials();
  await kms.close();
});
const settings = () => ({ addr: kms.addr, mount: "transit", key: "c2pa-claim-signing", tokenFile });

describe("the key source in a KMS", () => {
  it("gives the chain stored with the key and has a digest signed", async () => {
    const source = new TransitKeySource(settings());
    const material = await source.material();
    expect(material.alg).toBe("es256");
    expect(material.certs).toEqual(pemCertificates(PROFILE_C2PA_CHAIN));
    expect(material.certs).toHaveLength(2);
    const signature = await source.sign(material, Buffer.from("what the library wants signed"));
    expect(signature).toHaveLength(64);
    const asked = kms.signed.at(-1)!;
    // The digest, not the bytes; r and s, not ASN.1; and the version whose certificate it is.
    expect(Buffer.from(asked.input, "base64")).toHaveLength(32);
    expect(asked).toMatchObject({
      prehashed: true,
      marshaling_algorithm: "jws",
      key_version: 1,
      token: "s.signer-token",
    });
  });

  it("signs with the newest version that has a certificate: a rotated key waits for its own", async () => {
    kms.key.chains = { 1: PROFILE_C2PA_CHAIN, 2: "" };
    try {
      const source = new TransitKeySource(settings());
      const material = await source.material();
      await source.sign(material, Buffer.from("x"));
      expect(kms.signed.at(-1)!.key_version).toBe(1);
    } finally {
      kms.key.chains = { 1: PROFILE_C2PA_CHAIN };
    }
  });

  it("refuses a key that could leave the KMS, a key without a certificate, and a type it doesn't sign with", async () => {
    const refused = async (change: () => void) => {
      const before = structuredClone(kms.key);
      change();
      try {
        return await new TransitKeySource(settings()).material().then(
          () => "accepted",
          (e: Error) => e.message,
        );
      } finally {
        Object.assign(kms.key, before);
      }
    };
    expect(await refused(() => (kms.key.exportable = true))).toMatch(/can leave the KMS/);
    expect(await refused(() => (kms.key.allow_plaintext_backup = true))).toMatch(/can leave the KMS/);
    expect(await refused(() => (kms.key.chains = { 1: "" }))).toMatch(/no certificate chain/);
    expect(await refused(() => (kms.key.type = "rsa-2048"))).toMatch(/rsa-2048/);
    // The chain stored with the key is another key's: nothing would verify.
    expect(await refused(() => (kms.key.chains = { 1: TEST_C2PA_CHAIN }))).toMatch(/isn't for this key/);
  });

  it.skipIf(process.platform === "win32")("reaches a KMS that listens on a Unix socket only", async () => {
    const local = await fakeTransit({
      keyPem: PROFILE_C2PA_KEY,
      chain: PROFILE_C2PA_CHAIN,
      token: "s.signer-token",
      socketPath: join(dir, "bao.sock"),
    });
    try {
      expect(local.addr).toBe(`unix:${join(dir, "bao.sock")}`);
      const source = new TransitKeySource({ ...settings(), addr: local.addr });
      expect(await source.sign(await source.material(), Buffer.from("x"))).toHaveLength(64);
    } finally {
      await local.close();
    }
  });

  it("says what the KMS said, and never the token", async () => {
    const other = join(dir, "wrong-token");
    writeFileSync(other, "s.not-the-token");
    const message = await new TransitKeySource({ ...settings(), tokenFile: other }).material().then(
      () => "",
      (e: Error) => e.message,
    );
    // own words: fixtures/fake-transit.ts answers these words; the test checks that they are passed on.
    expect(message).toBe("the KMS answered 403: permission denied");
    expect(new TransitKeySource({ ...settings(), addr: "http://user:secret@127.0.0.1:1" }).name).not.toContain(
      "secret",
    );
  });
});

// The checked native library (deploy/c2pa-binary.mjs); CI fetches it, elsewhere the test runs where it is.
const library = process.env.C2PA_LIBRARY_PATH;
const loads = (() => {
  try {
    if (!library || !existsSync(library)) return false;
    createRequire(import.meta.url)(library);
    return true;
  } catch {
    return false;
  }
})();
describe.skipIf(!loads)("Content Credentials signed through a KMS", () => {
  const config = () => ({
    contentCredentials: {
      cert: null,
      key: null,
      alg: "es256" as const,
      tsaUrl: null,
      socket: null,
      stored: null,
      trustAnchors: join(dir, "anchors.pem"),
      transit: settings(),
    },
  });

  it("signs a file with a key this process never holds", async () => {
    resetContentCredentials();
    const before = kms.signed.length;
    const file = png();
    const marked = await markAiMedia(config(), file, { generator: "FLUX.2 [pro]", kind: "cover" });
    expect(marked.credentials).toBe("ours");
    expect(await inspectCredentials(config(), marked.data)).toMatchObject({
      state: "trusted",
      ai: true,
      signer: PROFILE_C2PA_SIGNER,
    });
    // One request, and it carried a digest: the picture never went to the KMS.
    expect(kms.signed.slice(before)).toHaveLength(1);
    expect(Buffer.from(kms.signed.at(-1)!.input, "base64")).toHaveLength(32);
    expect(contentCredentialsKeySource(config())).toContain("transit key transit/c2pa-claim-signing");
    // The room kept for the signature isn't wasteful: chain, signature and manifest in a few kilobytes.
    expect(marked.data.length - file.length).toBeLessThan(12_000);
  });

  it("goes on with the label alone while the KMS is away, and signs again when it is back", async () => {
    resetContentCredentials();
    kms.down = true;
    try {
      const marked = await markAiMedia(config(), png(), { generator: "FLUX.2 [pro]", kind: "cover" });
      expect(marked.credentials).toBe("none");
      expect(marked.marks).toEqual({ xmp: true, c2pa: false });
      expect(contentCredentialsError()).toMatch(/the KMS answered 503: Vault is sealed/);
    } finally {
      kms.down = false;
    }
    expect((await markAiMedia(config(), png(), { generator: "FLUX.2 [pro]", kind: "cover" })).credentials).toBe("ours");
  });
});
