import { createPublicKey, createVerify, X509Certificate } from "node:crypto";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { deflateSync } from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { inspectCredentials, markAiMedia, resetContentCredentials } from "../src/media/provenance.js";
import { testChainFor } from "../src/media/test-chain.js";
import { createTestApp, type TestContext } from "./helpers.js";
import { PROFILE_C2PA_KEY, TEST_C2PA_KEY } from "./fixtures/c2pa-test-ca.js";
import { fakeOkms, type FakeOkms } from "./fixtures/fake-okms.js";

/**
 * How Content Credentials are signed, as the console sets it (ADR 0364): kept in
 * platform_content_credentials_settings, read by the API every minute and put over the server's own
 * settings; what the console asks for (a test chain, a certificate request) is answered in the row.
 * No signing key is in the database: the key is in a key service, here a stand-in for OVHcloud's.
 */
let ctx: TestContext;
let kms: FakeOkms;
const sql = () => ctx.services.sql;
const settings = () => ctx.services.platformContentCredentials;
const config = () => ctx.config;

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

beforeAll(async () => {
  ctx = await createTestApp();
  kms = await fakeOkms({ keyPem: PROFILE_C2PA_KEY, token: null });
}, 120_000);
afterAll(async () => {
  await sql()`delete from platform_content_credentials_samples`;
  await sql()`delete from platform_content_credentials_settings`;
  resetContentCredentials();
  await kms.close();
  await ctx.close();
});
beforeEach(async () => {
  await sql()`delete from platform_content_credentials_settings`;
  await settings().refresh();
  resetContentCredentials();
});

// An access certificate's key, as the console seals it; any key will do for the stand-in.
const put = (more: { mode?: string; tsaUrl?: string | null; compress?: boolean } = {}) => sql()`
  insert into platform_content_credentials_settings (mode, key_source, okms_endpoint, okms_id, okms_key_id, okms_client_cert, okms_client_key, tsa_url, compress)
  values (${more.mode ?? "test"}, 'okms', ${kms.endpoint}, ${kms.okmsId}, ${kms.keyId}, '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----', ${ctx.services.kms.sealSecret(TEST_C2PA_KEY)},
          ${more.tsaUrl ?? null}, ${more.compress ?? true})`;
const row = async () =>
  (await sql()<Record<string, unknown>[]>`select * from platform_content_credentials_settings`)[0]!;

describe("the settings from the console", () => {
  it("go over the server's own, and the server's own come back when the row goes", async () => {
    const before = { ...config().contentCredentials };
    expect(before.okms).toBeNull();
    await put({ tsaUrl: "http://127.0.0.1:9/tsa", compress: false });
    await settings().refresh();
    expect(config().contentCredentials).toMatchObject({
      mode: "test",
      tsaUrl: "http://127.0.0.1:9/tsa",
      compress: false,
      okms: { endpoint: kms.endpoint, okmsId: kms.okmsId, keyId: kms.keyId },
    });
    expect(config().contentCredentials.ingestSigned).toBe(false);
    await sql()`update platform_content_credentials_settings set ingest_signed = true, updated_at = now()`;
    await settings().refresh();
    expect(config().contentCredentials.ingestSigned).toBe(true);
    // The access key stays sealed in the table.
    expect(((await row()).okmsClientKey as Buffer).toString("latin1")).not.toContain("PRIVATE KEY");
    await sql()`delete from platform_content_credentials_settings`;
    await settings().refresh();
    expect(config().contentCredentials).toMatchObject({
      mode: before.mode,
      tsaUrl: before.tsaUrl,
      compress: before.compress,
      okms: null,
    });
  });

  it("say why nothing is signed while the key has no certificate", async () => {
    await put();
    await settings().refresh();
    const r = await row();
    expect(r.loadedFor).not.toBeNull();
    expect(r.loadedAt).toBeNull();
    expect(String(r.loadError)).toMatch(loads ? /no certificate chain is set for the key yet/ : /C2PA library/);
  });

  it("answer a request for a certificate request, signed by the key in the key service", async () => {
    await put();
    await sql()`update platform_content_credentials_settings set csr_requested_at = now(), csr_subject = ${sql().json({ country: "EE", organization: "Example OU", commonName: "Example Academy" })}`;
    await settings().refresh();
    const r = await row();
    expect(r.csrError).toBeNull();
    expect(String(r.csrPem)).toMatch(/^-----BEGIN CERTIFICATE REQUEST-----/);
    expect(kms.signed.length).toBeGreaterThan(0);
    // Asked once: the next look makes no second one.
    const signed = kms.signed.length;
    await settings().refresh();
    expect(kms.signed.length).toBe(signed + (loads ? 0 : 0));
    // Without the key service there is nothing to ask.
    await sql()`delete from platform_content_credentials_settings`;
    await sql()`insert into platform_content_credentials_settings (csr_requested_at, csr_subject) values (now(), ${sql().json({ country: "EE", organization: "Example OU", commonName: "Example Academy" })})`;
    await settings().refresh();
    expect(String((await row()).csrError)).toMatch(/needs the key service set up first/);
  });

  it("make a test chain for the key and sign with it", async () => {
    await put();
    await sql()`update platform_content_credentials_settings set test_chain_requested_at = now()`;
    await settings().refresh();
    const made = await row();
    expect(made.testChainRequestedAt).toBeNull();
    expect(made.testChainError).toBeNull();
    expect(made.certIsTest).toBe(true);
    const certs = String(made.certChain)
      .match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g)!
      .map((c) => new X509Certificate(c));
    expect(certs).toHaveLength(2);
    // The signing certificate is for the key in the key service, issued by the test authority, which is its own.
    expect(certs[0]!.publicKey.export({ format: "jwk" })).toMatchObject(
      createPublicKey(PROFILE_C2PA_KEY).export({ format: "jwk" }),
    );
    expect(certs[0]!.verify(certs[1]!.publicKey)).toBe(true);
    expect(certs[0]!.ca).toBe(false);
    expect(certs[1]!.ca).toBe(true);
    expect(certs[1]!.verify(certs[1]!.publicKey)).toBe(true);
    expect(certs[0]!.subject).toContain("test signer (tests only)");
    // The next look applies the new version and writes back what came of it.
    await settings().refresh();
    const r = await row();
    expect(r.loadedFor).not.toBeNull();
    if (!loads) return void expect(String(r.loadError)).toMatch(/C2PA library/);
    expect(r.loadError).toBeNull();
    expect(r.loadedAt).not.toBeNull();
    expect(r.keyProtection).toBe("HSM");
    expect(String(r.certSubject)).toContain("test signer (tests only)");
    // A file is signed through the key service, and reads as valid; under the test authority as trusted.
    const marked = await markAiMedia(config(), png(), { generator: "OpenAI GPT Image", kind: "cover" });
    expect(marked.credentials).toBe("ours");
    expect(await inspectCredentials(config(), marked.data)).toMatchObject({ state: "unrecognised", ai: true });
  }, 60_000);
});

describe("the self-test", () => {
  it("makes a file of each kind, signs it and reads it back, when the console asks", async () => {
    await put();
    await sql()`update platform_content_credentials_settings set test_chain_requested_at = now()`;
    await settings().refresh();
    await sql()`update platform_content_credentials_settings set samples_requested_at = now()`;
    await settings().refresh();
    const r = await row();
    expect(r.samplesError).toBeNull();
    expect(r.samplesMadeAt).not.toBeNull();
    const files = await sql()<
      {
        format: string;
        mediaType: string;
        data: Buffer | null;
        bytes: number;
        outcome: string | null;
        state: string | null;
        signer: string | null;
        saysAi: boolean | null;
        version: string | null;
        error: string | null;
      }[]
    >`
      select * from platform_content_credentials_samples`;
    expect(files.map((f) => f.format).sort()).toEqual([
      "jpeg",
      "jpeg-derived",
      "mp3",
      "mp3-cut",
      "mp4",
      "mp4-cut",
      "pdf",
      "png",
      "png-upload",
      "wav",
    ]);
    // What needs no encoder is always made; the others where ffmpeg is here, and say why where it isn't.
    for (const f of files) {
      if (["png", "wav", "pdf", "png-upload"].includes(f.format)) expect(f.error, f.format).toBeNull();
      // Without the C2PA library nothing is signed, so nothing can be derived from a signed PNG either.
      if (f.error) {
        expect(f.error, f.format).toMatch(loads ? /ffmpeg/ : /ffmpeg|signed (PNG|MP4|MP3) of this run is missing/);
        continue;
      }
      expect(f.bytes, f.format).toBe(f.data!.length);
      if (!loads) {
        expect(["none", "unchecked"], f.format).toContain(f.outcome);
        continue;
      }
      expect(f, f.format).toMatchObject({
        outcome: "ours",
        state: "unrecognised",
        saysAi: true,
        signer: expect.stringContaining("test"),
      });
    }
    if (loads) expect(files.find((f) => f.format === "wav")!.version).toMatch(/^1\.0\.0\+/);
    // The two that open a file (ADR 0372): `c2pa.opened` first, never with a digital source type.
    if (loads) {
      const { Reader } = await import("@contentauth/c2pa-node");
      for (const key of ["png-upload", "jpeg-derived", "mp4-cut", "mp3-cut"]) {
        const f = files.find((x) => x.format === key)!;
        if (f.error) continue;
        const store = (await Reader.fromAsset({ buffer: f.data!, mimeType: f.mediaType }))!.json() as {
          active_manifest: string;
          manifests: Record<
            string,
            {
              assertions: {
                label: string;
                data: { actions?: { action: string; digitalSourceType?: string }[]; allActionsIncluded?: boolean };
              }[];
            }
          >;
        };
        const actions = store.manifests[store.active_manifest]!.assertions.find((a) =>
          a.label.startsWith("c2pa.actions"),
        )!.data;
        expect(actions.actions![0], key).toMatchObject({ action: "c2pa.opened" });
        expect(actions.actions![0]!.digitalSourceType, key).toBeUndefined();
        expect(actions.allActionsIncluded, key).toBe(true);
      }
      expect(files.find((x) => x.format === "jpeg-derived")?.error ?? null).toBeNull();
      expect(files.find((x) => x.format === "mp3-cut")).toMatchObject({
        mediaType: "audio/mpeg",
        outcome: "ours",
        saysAi: true,
      });
    }
    // Asked once: the next look makes nothing new.
    const made = (await row()).samplesMadeAt;
    await settings().refresh();
    expect((await row()).samplesMadeAt).toEqual(made);
  }, 120_000);
});

describe("a test chain", () => {
  it("is a signing certificate with the policy's key usages under an authority of its own", () => {
    const jwk = createPublicKey(PROFILE_C2PA_KEY).export({ format: "jwk" }) as { crv: string; x: string; y: string };
    const [leaf, root] = testChainFor(
      { curve: jwk.crv, x: jwk.x, y: jwk.y },
      "Example Academy",
      30,
      new Date("2026-11-14T12:00:00Z"),
    )
      .match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g)!
      .map((c) => new X509Certificate(c));
    expect(leaf!.keyUsage).toEqual(["1.3.6.1.4.1.62558.2.1", "1.3.6.1.5.5.7.3.36"]);
    expect(leaf!.checkIssued(root!)).toBe(true);
    // fixed clock: a date the test's certificate states
    expect(new Date(leaf!.validTo).toISOString().slice(0, 10)).toBe("2026-12-14");
    expect(leaf!.subject).toContain("O=Example Academy (test only)");
    expect(createVerify("sha256")).toBeDefined();
  });
});
