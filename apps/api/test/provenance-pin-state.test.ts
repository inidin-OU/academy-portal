/**
 * Pins the module state of media/provenance.ts without the native C2PA library: the log line every marked file
 * leaves, why a signer is missing, what a reset forgets and keeps, the key source and time-stamp notes.
 */
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  contentCredentialsError,
  contentCredentialsKeyProtection,
  contentCredentialsKeySource,
  contentCredentialsOn,
  contentCredentialsProduct,
  markAiMedia,
  markUploadedMedia,
  recordContentCredentials,
  resetContentCredentials,
  timeStampsMissedCount,
  timeStampsNote,
  type ContentCredentialsLine,
} from "../src/media/provenance.js";
import { png, sha, webp } from "./provenance-pin-files.js";

const lines: ContentCredentialsLine[] = [];
let library: string | undefined;
let product: string;
// Without the library on purpose (CI sets C2PA_LIBRARY_PATH): every path here ends before anything is signed.
beforeAll(() => {
  library = process.env.C2PA_LIBRARY_PATH;
  delete process.env.C2PA_LIBRARY_PATH;
  product = contentCredentialsProduct();
  contentCredentialsProduct("Academy");
});
beforeEach(() => {
  lines.length = 0;
  recordContentCredentials((line) => void lines.push(line));
  resetContentCredentials();
});
afterAll(() => {
  if (library) process.env.C2PA_LIBRARY_PATH = library;
  recordContentCredentials(null);
  contentCredentialsProduct(product);
  resetContentCredentials();
});

const off = { cert: null, key: null, alg: "es256" as const, tsaUrl: null, socket: null, stored: null };
type Settings = Partial<Parameters<typeof timeStampsNote>[0]["contentCredentials"]>;
const conf = (o: Settings = {}) => ({ contentCredentials: { ...off, ...o } });
const dir = tmpdir();
const transit = { addr: "http://user:pw@127.0.0.1:8200", mount: "transit", key: "c2pa", tokenFile: join(dir, "t") };
const okms = {
  endpoint: "https://eu-west-rbx.okms.ovh.net",
  okmsId: "id-1",
  keyId: "key-1",
  chainFile: join(dir, "c"),
  clientCert: join(dir, "cc"),
  clientKey: join(dir, "ck"),
};
const cover = { generator: "FLUX.2 [pro]", kind: "cover" } as const;
const NO_LIBRARY = "the C2PA library isn't set up on this server";
const LABELLED = { len: 733, sha: "ef6b3c39163097d99efc1df39dd310eb1f862fd6645f918c26d0a8f09aee2668" };

describe("the line a marked file leaves", () => {
  it("has exactly these fields, in this order, with the defaults for mode and key source", async () => {
    const marked = await markAiMedia(conf(), png(), cover);
    expect({ len: marked.data.length, sha: sha(marked.data) }).toEqual(LABELLED);
    expect(lines).toEqual([
      {
        kind: "cover",
        generator: "FLUX.2 [pro]",
        mediaType: "image/png",
        bytes: 73,
        came: null,
        outcome: "none",
        reason: NO_LIBRARY,
        mode: "test",
        keySource: "file",
      },
    ]);
    expect(Object.keys(lines[0]!)).toEqual([
      "kind",
      "generator",
      "mediaType",
      "bytes",
      "came",
      "outcome",
      "reason",
      "mode",
      "keySource",
    ]);
  });

  it("names the generator as it goes into a file", async () => {
    // A previous signer failure must not be attributed to this WebP.
    expect(await contentCredentialsOn(conf())).toBe(false);
    await markAiMedia(conf(), webp(), { generator: "  Mid<journey>  v7 ", kind: "readAloud" });
    expect(lines).toEqual([
      {
        kind: "readAloud",
        generator: "Mid journey v7",
        mediaType: "image/webp",
        bytes: 64,
        came: null,
        outcome: "none",
        reason: "this kind of file can not be signed",
        mode: "test",
        keySource: "file",
      },
    ]);
  });

  it("says which key source the settings name: okms before transit before a file", async () => {
    await markAiMedia(conf({ transit }), png(), cover);
    resetContentCredentials();
    await markAiMedia(conf({ okms }), png(), cover);
    resetContentCredentials();
    await markAiMedia(conf({ transit, okms }), png(), cover);
    expect(lines.map((l) => [l.keySource, l.reason])).toEqual([
      ["transit", `transit key transit/c2pa at http://127.0.0.1:8200: ${NO_LIBRARY}`],
      ["okms", `OVHcloud KMS key key-1 at eu-west-rbx.okms.ovh.net: ${NO_LIBRARY}`],
      // The signer takes transit where both are set; the line says okms.
      ["okms", `transit key transit/c2pa at http://127.0.0.1:8200: ${NO_LIBRARY}`],
    ]);
  });

  it("keeps each concurrent marking's own signer failure", async () => {
    await Promise.all([markAiMedia(conf({ transit }), png(), cover), markAiMedia(conf({ mode: "off" }), png(), cover)]);
    expect(lines.map((l) => l.reason).sort()).toEqual([
      "Content Credentials are switched off (C2PA_MODE=off)",
      `transit key transit/c2pa at http://127.0.0.1:8200: ${NO_LIBRARY}`,
    ]);
  });

  it("is never kept without a recorder, and a recorder that throws fails no file", async () => {
    recordContentCredentials(() => {
      throw new Error("the database is away");
    });
    const marked = await markAiMedia(conf(), png(), cover);
    expect({ len: marked.data.length, sha: sha(marked.data) }).toEqual(LABELLED);
    expect(marked).toMatchObject({ marks: { xmp: true, c2pa: false }, credentials: "none", came: null });
    recordContentCredentials(null);
    const upload = await markUploadedMedia(conf(), png(), { declaredAi: true });
    expect(upload).toMatchObject({ marks: { xmp: false, c2pa: false }, credentials: "none", came: null, ai: true });
    expect(lines).toEqual([]);
  });
});

describe("why no signer is there", () => {
  it("says so for a key file, for a KMS key, and when switched off", async () => {
    await markAiMedia(conf(), png(), cover);
    expect(contentCredentialsError()).toBe(NO_LIBRARY);
    await markAiMedia(conf({ mode: "off" }), png(), cover);
    expect(contentCredentialsError()).toBe("Content Credentials are switched off (C2PA_MODE=off)");
    expect(lines.at(-1)).toMatchObject({
      mode: "off",
      outcome: "none",
      reason: "Content Credentials are switched off (C2PA_MODE=off)",
    });
    await markAiMedia(conf({ transit }), png(), cover);
    expect(contentCredentialsError()).toBe(`transit key transit/c2pa at http://127.0.0.1:8200: ${NO_LIBRARY}`);
  });

  it("asks again once C2PA_MODE=off has dropped the signer", async () => {
    await markAiMedia(conf(), png(), cover);
    await markAiMedia(conf({ mode: "off" }), png(), cover);
    // Switched off forgets the signer: the next try with the earlier settings fails again, with its own reason.
    await markAiMedia(conf(), png(), cover);
    expect(lines.map((l) => l.reason)).toEqual([
      NO_LIBRARY,
      "Content Credentials are switched off (C2PA_MODE=off)",
      NO_LIBRARY,
    ]);
  });

  it("is said by contentCredentialsOn too", async () => {
    expect(await contentCredentialsOn(conf())).toBe(false);
    expect(contentCredentialsError()).toBe(NO_LIBRARY);
    expect(await contentCredentialsOn(conf({ transit }))).toBe(false);
    expect(contentCredentialsError()).toBe(`transit key transit/c2pa at http://127.0.0.1:8200: ${NO_LIBRARY}`);
  });
});

describe("a reset", () => {
  it("keeps the last reason and the count of missed time-stamps", async () => {
    await markAiMedia(conf({ mode: "off" }), png(), cover);
    const missed = timeStampsMissedCount();
    resetContentCredentials();
    expect(contentCredentialsError()).toBe("Content Credentials are switched off (C2PA_MODE=off)");
    expect(timeStampsMissedCount()).toBe(missed);
  });

  it("keeps the recorder", async () => {
    resetContentCredentials();
    await markAiMedia(conf(), png(), cover);
    expect(lines).toHaveLength(1);
  });
});

describe("the key source and the time-stamp note", () => {
  it("name where the key is", () => {
    expect(contentCredentialsKeySource(conf())).toBe("a key file of this server");
    expect(contentCredentialsKeySource(conf({ transit }))).toBe("transit key transit/c2pa at http://127.0.0.1:8200");
    expect(contentCredentialsKeySource(conf({ okms }))).toBe("OVHcloud KMS key key-1 at eu-west-rbx.okms.ovh.net");
    expect(contentCredentialsKeySource(conf({ transit, okms }))).toBe(
      "transit key transit/c2pa at http://127.0.0.1:8200",
    );
    // The protection is known once the KMS has been asked; a key file has none.
    expect(contentCredentialsKeyProtection(conf())).toBeNull();
    expect(contentCredentialsKeyProtection(conf({ transit }))).toBeNull();
    expect(contentCredentialsKeyProtection(conf({ okms }))).toBeNull();
  });

  it("say what time-stamps cost or can't do", () => {
    const tsa = "http://tsa.example";
    const cannot = (alg: string) =>
      `C2PA_TSA_URL is set, and a ${alg} key file can't be used with it: signatures carry no time-stamp`;
    expect(timeStampsNote(conf())).toBeNull();
    expect(timeStampsNote(conf({ mode: "off" }))).toBeNull();
    expect(timeStampsNote(conf({ mode: "production" }))).toBe(
      "no time-stamp authority is set (C2PA_TSA_URL): signatures stop validating when the certificate runs out",
    );
    expect(timeStampsNote(conf({ tsaUrl: tsa }))).toBeNull();
    expect(timeStampsNote(conf({ tsaUrl: tsa, alg: "ps384" }))).toBeNull();
    expect(timeStampsNote(conf({ tsaUrl: tsa, alg: "ed25519" }))).toBeNull();
    expect(timeStampsNote(conf({ tsaUrl: tsa, alg: "rs256" as never }))).toBe(cannot("rs256"));
    expect(timeStampsNote(conf({ tsaUrl: tsa, alg: "rs256" as never, mode: "production" }))).toBe(cannot("rs256"));
    expect(timeStampsNote(conf({ tsaUrl: tsa, alg: "es256k" as never }))).toBe(cannot("es256k"));
    // A KMS key signs through the callback whatever the setting says.
    expect(timeStampsNote(conf({ tsaUrl: tsa, alg: "rs256" as never, transit }))).toBeNull();
  });
});
