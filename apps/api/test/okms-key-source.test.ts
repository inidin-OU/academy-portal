import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { OkmsKeySource } from "../src/media/key-source.js";
import {
  ContentCredentialsUnavailable,
  inspectCredentials,
  markAiMedia,
  markAiStream,
  resetContentCredentials,
} from "../src/media/provenance.js";
import { Readable } from "node:stream";
import { PROFILE_C2PA_CHAIN, PROFILE_C2PA_KEY, TEST_C2PA_CHAIN } from "./fixtures/c2pa-test-ca.js";
import { fakeOkms, type FakeOkms } from "./fixtures/fake-okms.js";

/**
 * The key for Content Credentials in OVHcloud's Key Management Service (ADR 0303), and what
 * production does when no signature can be had: no file.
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

const dir = mkdtempSync(join(tmpdir(), "c2pa-okms-"));
writeFileSync(join(dir, "token"), "pat.signer\n");
writeFileSync(join(dir, "chain.pem"), PROFILE_C2PA_CHAIN);
writeFileSync(join(dir, "other-chain.pem"), TEST_C2PA_CHAIN);
writeFileSync(
  join(dir, "anchors.pem"),
  PROFILE_C2PA_CHAIN.slice(PROFILE_C2PA_CHAIN.indexOf("-----BEGIN CERTIFICATE-----", 10)),
);

let kms: FakeOkms;
beforeAll(async () => {
  kms = await fakeOkms({ keyPem: PROFILE_C2PA_KEY, token: "pat.signer" });
});
afterAll(async () => {
  resetContentCredentials();
  await kms.close();
});
const settings = () => ({
  endpoint: kms.endpoint,
  okmsId: kms.okmsId,
  keyId: kms.keyId,
  chainFile: join(dir, "chain.pem"),
  tokenFile: join(dir, "token"),
});

describe("the key source in OVHcloud KMS", () => {
  it("has a digest signed, and takes the signature as r and s or as ASN.1", async () => {
    const source = new OkmsKeySource(settings());
    const material = await source.material();
    expect(material.alg).toBe("es256");
    expect(material.certs).toHaveLength(2);
    for (const form of ["raw", "der"] as const) {
      kms.answers = form;
      expect(await source.sign(material, Buffer.from("what the library wants signed")), form).toHaveLength(64);
    }
    kms.answers = "raw";
    const asked = kms.signed.at(-1)!;
    expect(Buffer.from(asked.message, "base64")).toHaveLength(32);
    expect(asked).toMatchObject({ alg: "ES256", isdigest: true, format: "raw", authorization: "Bearer pat.signer" });
  });

  it("takes the certificate only if it is this key's", async () => {
    const message = await new OkmsKeySource({ ...settings(), chainFile: join(dir, "other-chain.pem") }).material().then(
      () => "",
      (e: Error) => e.message,
    );
    expect(message).toMatch(/isn't for this key \(the public keys differ\)/);
  });

  it("refuses a key that isn't active, may not sign, is of another kind, or whose private part the KMS hands out", async () => {
    const refused = async (change: () => void) => {
      const before = structuredClone(kms.key);
      change();
      try {
        return await new OkmsKeySource(settings()).material().then(
          () => "accepted",
          (e: Error) => e.message,
        );
      } finally {
        Object.assign(kms.key, before);
      }
    };
    expect(await refused(() => (kms.key.state = "deactivated"))).toMatch(/deactivated, not active/);
    expect(await refused(() => (kms.key.operations = ["verify"]))).toMatch(/may not sign/);
    expect(await refused(() => (kms.key.type = "RSA"))).toMatch(/the key is RSA/);
    expect(await refused(() => (kms.key.handsOutPrivatePart = true))).toMatch(/private part can leave the KMS/);
  });

  it("says what the KMS said, and never the token; wants https away from this machine", async () => {
    writeFileSync(join(dir, "wrong-token"), "pat.other");
    expect(
      await new OkmsKeySource({ ...settings(), tokenFile: join(dir, "wrong-token") }).material().then(
        () => "",
        (e: Error) => e.message,
      ),
    ).toBe("the KMS answered 401: unauthorized");
    expect(
      await new OkmsKeySource({ ...settings(), endpoint: "http://kms.example" }).material().then(
        () => "",
        (e: Error) => e.message,
      ),
    ).toBe("the KMS address is https");
    expect(
      await new OkmsKeySource({ ...settings(), tokenFile: null }).material().then(
        () => "",
        (e: Error) => e.message,
      ),
    ).toMatch(/no way to sign in/);
  });

  it("the settings ask for all of it", () => {
    const env = {
      ...process.env,
      C2PA_KEY_SOURCE: "okms",
      C2PA_OKMS_ENDPOINT: "https://eu-west-rbx.okms.ovh.net",
      C2PA_OKMS_ID: kms.okmsId,
      C2PA_OKMS_KEY_ID: kms.keyId,
      C2PA_SIGNING_CERT: "/etc/academy/c2pa/chain.pem",
      C2PA_OKMS_TOKEN_FILE: undefined,
      C2PA_OKMS_CLIENT_CERT: undefined,
      C2PA_OKMS_CLIENT_KEY: undefined,
    };
    expect(() => loadConfig(env)).toThrow(/C2PA_OKMS_CLIENT_CERT with C2PA_OKMS_CLIENT_KEY, or C2PA_OKMS_TOKEN_FILE/);
    expect(() => loadConfig({ ...env, C2PA_OKMS_ID: undefined })).toThrow(/C2PA_KEY_SOURCE=okms needs/);
    expect(
      loadConfig({ ...env, C2PA_OKMS_CLIENT_CERT: "/a.pem", C2PA_OKMS_CLIENT_KEY: "/a.key" }).contentCredentials.okms,
    ).toMatchObject({
      endpoint: "https://eu-west-rbx.okms.ovh.net",
      chainFile: "/etc/academy/c2pa/chain.pem",
      clientCert: "/a.pem",
    });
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
describe.skipIf(!loads)("Content Credentials signed through OVHcloud KMS, and nothing unsigned in production", () => {
  const base = {
    cert: null,
    key: null,
    alg: "es256" as const,
    tsaUrl: null,
    socket: null,
    stored: null,
    trustAnchors: join(dir, "anchors.pem"),
  };
  const config = (mode: "production" | "test" = "production") => ({
    contentCredentials: { ...base, mode, okms: settings() },
  });
  const info = { generator: "FLUX.2 [pro]", kind: "cover" } as const;

  it("signs in production with a key that stays in the KMS: one signature to prove itself, one per file", async () => {
    resetContentCredentials();
    const before = kms.signed.length;
    const marked = await markAiMedia(config(), png(), info);
    expect(marked.credentials).toBe("ours");
    expect(await inspectCredentials(config(), marked.data)).toMatchObject({ state: "trusted", ai: true });
    expect(kms.signed.length - before).toBe(2);
  });

  it("makes no file in production while the KMS is away, and makes them again when it is back", async () => {
    resetContentCredentials();
    kms.down = true;
    try {
      const error = await markAiMedia(config(), png(), info).then(
        () => null,
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(ContentCredentialsUnavailable);
      expect(error).toMatchObject({
        statusCode: 503,
        code: "content_credentials_unavailable",
        reason: expect.stringMatching(/the KMS answered 503/),
      });
      // What the person reads names no KMS and no reason.
      expect((error as Error).message).toBe(
        "AI media can not be made at the moment: their Content Credentials can not be signed",
      );
    } finally {
      kms.down = false;
    }
    expect((await markAiMedia(config(), png(), info)).credentials).toBe("ours");
  });

  it("outside production the file gets the label alone, as before", async () => {
    resetContentCredentials();
    kms.down = true;
    try {
      expect(await markAiMedia(config("test"), png(), info)).toMatchObject({
        credentials: "none",
        marks: { xmp: true, c2pa: false },
      });
    } finally {
      kms.down = false;
    }
  });

  it("makes no file in production for what can't be signed: an unknown format, a download while the KMS is away", async () => {
    resetContentCredentials();
    await expect(
      markAiMedia(config(), Buffer.from("GIF89a not a format the portal signs"), info),
    ).rejects.toBeInstanceOf(ContentCredentialsUnavailable);
    kms.down = true;
    try {
      await expect(
        markAiStream(config(), Readable.from([png()]), { generator: "HeyGen", kind: "avatarVideo" }),
      ).rejects.toBeInstanceOf(ContentCredentialsUnavailable);
    } finally {
      kms.down = false;
    }
  });
});
