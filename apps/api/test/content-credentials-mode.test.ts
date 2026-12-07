import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import {
  contentCredentialsError,
  contentCredentialsOn,
  inspectCredentials,
  markAiMedia,
  resetContentCredentials,
  timeStampsMissedCount,
  timeStampsNote,
} from "../src/media/provenance.js";
import {
  PROFILE_C2PA_CHAIN,
  PROFILE_C2PA_KEY,
  ROOTED_C2PA_INTERMEDIATE,
  ROOTED_C2PA_KEY,
  ROOTED_C2PA_ROOT,
  ROOTED_C2PA_SIGNER,
  TEST_C2PA_CHAIN,
  TEST_C2PA_KEY,
  TEST_C2PA_SIGNER,
} from "./fixtures/c2pa-test-ca.js";
import { fakeTransit, type FakeTransit } from "./fixtures/fake-transit.js";

/**
 * How Content Credentials run (ADR 0299): in production the signer proves itself against the trust
 * list before it signs anything; `off` signs nothing; a time-stamp authority that doesn't answer stops no signing outside production.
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

describe("the settings", () => {
  it("want the key source said outright in production", () => {
    const env = { ...process.env, C2PA_KEY_SOURCE: undefined, C2PA_MODE: "production" };
    expect(() => loadConfig(env)).toThrow(/C2PA_MODE=production needs C2PA_KEY_SOURCE/);
    expect(loadConfig({ ...env, C2PA_KEY_SOURCE: "file" }).contentCredentials).toMatchObject({
      mode: "production",
      transit: null,
    });
    expect(
      loadConfig({ ...process.env, C2PA_MODE: undefined, C2PA_KEY_SOURCE: undefined }).contentCredentials,
    ).toMatchObject({ mode: "test", transit: null });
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
describe.skipIf(!loads)("the mode Content Credentials run in", () => {
  const dir = mkdtempSync(join(tmpdir(), "c2pa-mode-"));
  writeFileSync(join(dir, "chain.pem"), TEST_C2PA_CHAIN);
  writeFileSync(join(dir, "key.pem"), TEST_C2PA_KEY);
  writeFileSync(
    join(dir, "anchors.pem"),
    TEST_C2PA_CHAIN.slice(TEST_C2PA_CHAIN.indexOf("-----BEGIN CERTIFICATE-----", 10)),
  );
  writeFileSync(
    join(dir, "profile-anchors.pem"),
    PROFILE_C2PA_CHAIN.slice(PROFILE_C2PA_CHAIN.indexOf("-----BEGIN CERTIFICATE-----", 10)),
  );
  writeFileSync(join(dir, "token"), "s.signer-token");
  const file = {
    cert: join(dir, "chain.pem"),
    key: join(dir, "key.pem"),
    alg: "es256" as const,
    tsaUrl: null,
    socket: null,
    stored: null,
  };
  const info = { generator: "FLUX.2 [pro]", kind: "cover" } as const;

  let kms: FakeTransit;
  beforeAll(async () => {
    kms = await fakeTransit({ keyPem: PROFILE_C2PA_KEY, chain: PROFILE_C2PA_CHAIN, token: "s.signer-token" });
  });
  afterAll(async () => {
    resetContentCredentials();
    await kms.close();
  });

  it("test mode signs with the test certificate, as before", async () => {
    resetContentCredentials();
    expect((await markAiMedia({ contentCredentials: { ...file, mode: "test" } }, png(), info)).credentials).toBe(
      "ours",
    );
  });

  it("production signs nothing with a certificate the trust list doesn't know, and says why", async () => {
    resetContentCredentials();
    const config = { contentCredentials: { ...file, mode: "production" as const } };
    // And so no file is made (ADR 0303).
    await expect(markAiMedia(config, png(), info)).rejects.toMatchObject({
      code: "content_credentials_unavailable",
      reason: expect.stringMatching(/isn't under a certification authority/),
    });
    expect(contentCredentialsError()).toBe(
      `production mode: the certificate of "${TEST_C2PA_SIGNER}" isn't under a certification authority on the C2PA trust list; nothing is signed with it`,
    );
    expect(await contentCredentialsOn(config)).toBe(false);
  });

  it("production signs once the signer has proved itself against the trust list", async () => {
    resetContentCredentials();
    const config = {
      contentCredentials: { ...file, mode: "production" as const, trustAnchors: join(dir, "anchors.pem") },
    };
    expect((await markAiMedia(config, png(), info)).credentials).toBe("ours");
    expect(contentCredentialsError()).toBeNull();
    expect(await contentCredentialsOn(config)).toBe(true);
  });

  it("production names the missing intermediate where the chain holds only the signing certificate", async () => {
    writeFileSync(join(dir, "rooted-anchors.pem"), ROOTED_C2PA_ROOT);
    writeFileSync(join(dir, "rooted-key.pem"), ROOTED_C2PA_KEY);
    writeFileSync(join(dir, "rooted-leaf.pem"), ROOTED_C2PA_SIGNER);
    writeFileSync(join(dir, "rooted-chain.pem"), ROOTED_C2PA_SIGNER + ROOTED_C2PA_INTERMEDIATE);
    const rooted = (cert: string) => ({
      contentCredentials: {
        ...file,
        cert: join(dir, cert),
        key: join(dir, "rooted-key.pem"),
        mode: "production" as const,
        trustAnchors: join(dir, "rooted-anchors.pem"),
      },
    });
    resetContentCredentials();
    await expect(markAiMedia(rooted("rooted-leaf.pem"), png(), info)).rejects.toMatchObject({
      code: "content_credentials_unavailable",
    });
    expect(contentCredentialsError()).toBe(
      'production mode: the chain holds only the signing certificate; the certificate of "Example C2PA ICA (tests only)" that issued it is missing, so a verifier can\'t link it to the C2PA trust list. Put the chain in again: the signing certificate first, then "Example C2PA ICA (tests only)" (and any further intermediates, without the root); nothing is signed with it',
    );
    // With the intermediate the same signer proves itself.
    resetContentCredentials();
    expect((await markAiMedia(rooted("rooted-chain.pem"), png(), info)).credentials).toBe("ours");
    expect(contentCredentialsError()).toBeNull();
  });

  it("production through a KMS: one signature to prove itself, then one per file; a proof the KMS couldn't make isn't kept", async () => {
    resetContentCredentials();
    const config = {
      contentCredentials: {
        ...file,
        cert: null,
        key: null,
        mode: "production" as const,
        trustAnchors: join(dir, "profile-anchors.pem"),
        transit: { addr: kms.addr, mount: "transit", key: "c2pa-claim-signing", tokenFile: join(dir, "token") },
      },
    };
    kms.failSigning = true;
    try {
      await expect(markAiMedia(config, png(), info)).rejects.toMatchObject({ code: "content_credentials_unavailable" });
      expect(contentCredentialsError()).toMatch(/the signer could not prove itself: .*the KMS answered 500/);
    } finally {
      kms.failSigning = false;
    }
    const before = kms.signed.length;
    expect((await markAiMedia(config, png(), info)).credentials).toBe("ours");
    expect(kms.signed.length - before).toBe(2);
    expect((await markAiMedia(config, png(), info)).credentials).toBe("ours");
    expect(kms.signed.length - before).toBe(3);
  });

  it("off signs nothing", async () => {
    resetContentCredentials();
    const marked = await markAiMedia({ contentCredentials: { ...file, mode: "off" } }, png(), info);
    expect(marked.credentials).toBe("none");
    expect(marked.marks).toEqual({ xmp: true, c2pa: false });
    expect(contentCredentialsError()).toMatch(/switched off/);
  });

  it("a time-stamp authority that doesn't answer stops no signing outside production (ADR 0362)", async () => {
    resetContentCredentials();
    // Nothing listens there: the file is signed all the same, without a time-stamp, and that is counted.
    const config = { contentCredentials: { ...file, tsaUrl: "http://127.0.0.1:9/tsa" } };
    const missed = timeStampsMissedCount();
    const marked = await markAiMedia(config, png(), info);
    expect(marked.credentials).toBe("ours");
    expect(await inspectCredentials(config, marked.data)).toMatchObject({ state: "unrecognised", timeStamped: false });
    expect(timeStampsMissedCount()).toBe(missed + 1);
    // Time-stamps are on with an authority set, so there is nothing to note; without one, production is told what that costs.
    expect(timeStampsNote(config)).toBeNull();
    expect(timeStampsNote({ contentCredentials: file })).toBeNull();
    expect(timeStampsNote({ contentCredentials: { ...file, mode: "production" } })).toMatch(
      /no time-stamp authority is set/,
    );
  });

  // A real time-stamp authority, only where one is named for the run (C2PA_TEST_TSA_URL): the suite asks nobody outside by itself.
  it.skipIf(!process.env.C2PA_TEST_TSA_URL)(
    "time-stamps a signature made with a key file",
    async () => {
      resetContentCredentials();
      const config = { contentCredentials: { ...file, tsaUrl: process.env.C2PA_TEST_TSA_URL! } };
      const missed = timeStampsMissedCount();
      const marked = await markAiMedia(config, png(), info);
      expect(await inspectCredentials(config, marked.data)).toMatchObject({
        state: "unrecognised",
        ai: true,
        timeStamped: true,
      });
      expect(timeStampsMissedCount()).toBe(missed);
    },
    30_000,
  );
});
