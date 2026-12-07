/**
 * Pins every marking path of media/provenance.ts that ends before a signature, without the native C2PA library:
 * in memory and on disk, for AI-made, uploaded and derived files. What each returns, the line it leaves, the reason
 * and whether production refuses the file.
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  contentCredentialsOn,
  contentCredentialsProduct,
  inspectCredentials,
  inspectCredentialsFile,
  markAiFile,
  markAiMedia,
  markAiStream,
  markDerivedFile,
  markDerivedMedia,
  markHere,
  markUploadedFile,
  markUploadedMedia,
  recordContentCredentials,
  resetContentCredentials,
  type ContentCredentialsLine,
} from "../src/media/provenance.js";
import { head, jpeg, png, sha, wav, webp } from "./provenance-pin-files.js";

const lines: ContentCredentialsLine[] = [];
const folders: string[] = [];
/** A folder of its own for files on disk, removed after the file's tests. */
const temp = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  folders.push(dir);
  return dir;
};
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
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
});

const off = { cert: null, key: null, alg: "es256" as const, tsaUrl: null, socket: null, stored: null };
const conf = (mode: "test" | "production" = "test", more: { socket?: string } = {}) => ({
  contentCredentials: { ...off, mode, ...more },
});
const cover = { generator: "FLUX.2 [pro]", kind: "cover" } as const;
const NO_LIBRARY = "the C2PA library isn't set up on this server";
const NOT_READ = "the C2PA library isn't here to read the file";
const UNSIGNABLE = "this kind of file can not be signed";
const REFUSED = {
  name: "ContentCredentialsUnavailable",
  code: "content_credentials_unavailable",
  statusCode: 503,
  message: "AI media can not be made at the moment: their Content Credentials can not be signed",
};
/** A PNG that holds the words a manifest box would: it may be signed, and nothing here can read it. */
const signedish = () => Buffer.concat([png(), Buffer.from("c2pa jumb", "latin1")]);
const line = (o: Partial<ContentCredentialsLine>): ContentCredentialsLine => ({
  kind: "cover",
  generator: "FLUX.2 [pro]",
  mediaType: "image/png",
  bytes: 73,
  came: null,
  outcome: "none",
  reason: NO_LIBRARY,
  mode: "test",
  keySource: "file",
  ...o,
});
const bytes = (b: Buffer) => ({ len: b.length, sha: sha(b) });
const LABELLED_PNG = { len: 733, sha: "ef6b3c39163097d99efc1df39dd310eb1f862fd6645f918c26d0a8f09aee2668" };
const PLAIN_PNG = { len: 73, sha: "b3fb6f8bc6ee1c3297f7f9fac1e7e450230246544c9bcf641c6ac1613414ba13" };
const WAV = { len: 3244, sha: "2976da01e205a110c9fa41d47659e238a5c6d3c3f3137582f2949853faa201dd" };
const refusal = async (p: Promise<unknown>) => {
  const err = await p.then(
    () => null,
    (e: Error & { code?: string; reason?: string; statusCode?: number }) => e,
  );
  return (
    err && {
      name: err.constructor.name,
      code: err.code,
      statusCode: err.statusCode,
      message: err.message,
      reason: err.reason,
    }
  );
};

describe("a file the AI made, in memory", () => {
  it("gets the label and a line saying why it isn't signed", async () => {
    const marked = await markAiMedia(conf(), png(), cover);
    expect(bytes(marked.data)).toEqual(LABELLED_PNG);
    expect(marked).toMatchObject({ marks: { xmp: true, c2pa: false }, credentials: "none", came: null });
    const jpg = await markAiMedia(conf(), jpeg(), { generator: "OpenAI GPT Image", kind: "slide" });
    expect(bytes(jpg.data)).toEqual({
      len: 771,
      sha: "4d4de022a32619a8f017b7d4f79ceea0cef8b213bbfc0a3c01a0b077e591cc03",
    });
    const sound = await markAiMedia(conf(), wav(), { generator: "ElevenLabs", kind: "lessonAudio" });
    expect(bytes(sound.data)).toEqual(WAV);
    expect(sound.marks).toEqual({ xmp: false, c2pa: false });
    const unknown = await markAiMedia(conf(), head("hello"), cover);
    expect(unknown).toMatchObject({ marks: { xmp: false, c2pa: false }, credentials: "none" });
    expect(lines).toEqual([
      line({}),
      line({ kind: "slide", generator: "OpenAI GPT Image", mediaType: "image/jpeg", bytes: 107 }),
      line({ kind: "lessonAudio", generator: "ElevenLabs", mediaType: "audio/wav", bytes: 3244 }),
      line({ mediaType: null, bytes: 64, reason: UNSIGNABLE }),
    ]);
  });

  it("reports why this file was refused even after a different signing failure", async () => {
    expect(await refusal(markAiMedia(conf("production"), png(), cover))).toEqual({ ...REFUSED, reason: NO_LIBRARY });
    expect(await refusal(markAiMedia(conf("production"), webp(), cover))).toEqual({ ...REFUSED, reason: UNSIGNABLE });
    expect(lines).toEqual([
      line({ outcome: "refused", mode: "production" }),
      line({ outcome: "refused", mode: "production", mediaType: "image/webp", bytes: 64, reason: UNSIGNABLE }),
    ]);
  });

  it("is left alone when it may carry Content Credentials nobody here can read", async () => {
    // Seed a different error before inspecting an unreadable manifest.
    expect(await contentCredentialsOn(conf())).toBe(false);
    const file = signedish();
    const marked = await markAiMedia(conf(), file, cover);
    expect(marked.data.equals(file)).toBe(true);
    expect(marked).toMatchObject({ marks: { xmp: false, c2pa: false }, credentials: "unchecked", came: null });
    expect(await refusal(markAiMedia(conf("production"), file, cover))).toEqual({ ...REFUSED, reason: NOT_READ });
    // "c2pa" alone isn't enough.
    const once = await markAiMedia(conf(), Buffer.concat([png(), Buffer.from("c2pa", "latin1")]), cover);
    expect(bytes(once.data)).toEqual(LABELLED_PNG);
    expect(lines).toEqual([
      line({ bytes: 82, outcome: "unchecked", reason: NOT_READ }),
      line({ bytes: 82, outcome: "refused", mode: "production", reason: NOT_READ }),
      line({ bytes: 77 }),
    ]);
  });

  it("falls back to the label here when the signer's socket can't be reached", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const socket =
        process.platform === "win32"
          ? String.raw`\\.\pipe\academy-provenance-pin-${process.pid}`
          : join(tmpdir(), `provenance-pin-${process.pid}.sock`);
      const marked = await markAiMedia(conf("test", { socket }), png(), cover);
      expect(bytes(marked.data)).toEqual(LABELLED_PNG);
      expect(marked.credentials).toBe("none");
      expect(await refusal(markAiMedia(conf("production", { socket }), png(), cover))).toEqual({
        ...REFUSED,
        reason: NO_LIBRARY,
      });
      expect(warn.mock.calls.map((c) => String(c[0]).split(":")[0])).toEqual([
        "Content Credentials signer not reached",
        "Content Credentials signer not reached",
      ]);
      expect(lines).toEqual([line({}), line({ outcome: "refused", mode: "production" })]);
    } finally {
      warn.mockRestore();
    }
  });

  it("keeps no line when marked here directly, and is marked the same when streamed", async () => {
    const here = await markHere(conf(), png(), cover);
    expect(bytes(here.data)).toEqual(LABELLED_PNG);
    expect(lines).toEqual([]);
    const out = await markAiStream(conf(), Readable.from([png().subarray(0, 10), png().subarray(10)]), cover);
    expect(bytes(Buffer.concat(await out.toArray()))).toEqual(LABELLED_PNG);
    expect(lines).toEqual([line({})]);
  });

  it("reads nothing without the library", async () => {
    const dir = temp("provenance-pin-read-");
    writeFileSync(join(dir, "a.png"), png());
    expect(await inspectCredentials(conf(), png())).toBeNull();
    expect(await inspectCredentials(conf(), webp())).toBeNull();
    expect(await inspectCredentialsFile(conf(), join(dir, "a.png"))).toBeNull();
  });
});

describe("an upload, in memory", () => {
  it("nobody calls AI-made is passed on without a line", async () => {
    const plain = await markUploadedMedia(conf("production"), png(), { declaredAi: false });
    expect(bytes(plain.data)).toEqual(PLAIN_PNG);
    expect(plain).toMatchObject({ marks: { xmp: false, c2pa: false }, credentials: "none", came: null, ai: false });
    const maybe = await markUploadedMedia(conf(), signedish(), { declaredAi: false });
    expect(maybe).toMatchObject({ credentials: "unchecked", came: null, ai: false });
    expect(lines).toEqual([]);
  });

  it("requires a supported format and credentials for AI uploads in production", async () => {
    const upload = { kind: "upload" as const, generator: "uploaded" };
    const test = await markUploadedMedia(conf(), png(), { declaredAi: true });
    expect(bytes(test.data)).toEqual(PLAIN_PNG);
    expect(test).toMatchObject({ marks: { xmp: false, c2pa: false }, credentials: "none", came: null, ai: true });
    expect(await refusal(markUploadedMedia(conf("production"), png(), { declaredAi: true }))).toEqual({
      ...REFUSED,
      reason: NOT_READ,
    });
    expect(await refusal(markUploadedMedia(conf("production"), webp(), { declaredAi: true }))).toEqual({
      ...REFUSED,
      reason: UNSIGNABLE,
    });
    const text = await markUploadedMedia(conf(), head("text"), { declaredAi: true });
    expect(text).toMatchObject({ credentials: "none", ai: true });
    expect(lines).toEqual([
      line({ ...upload, reason: NOT_READ }),
      line({ ...upload, reason: NOT_READ, outcome: "refused", mode: "production" }),
      line({
        ...upload,
        reason: UNSIGNABLE,
        mode: "production",
        mediaType: "image/webp",
        bytes: 64,
        outcome: "refused",
      }),
      line({ ...upload, reason: UNSIGNABLE, mediaType: null, bytes: 64 }),
    ]);
  });
});

describe("a file made from another, in memory", () => {
  const derived = { kind: "derived" as const, generator: "derived" };
  it("is passed on where the original carries nothing and nobody says AI", async () => {
    const a = await markDerivedMedia(conf("production"), png(), { original: null, action: "c2pa.transcoded" });
    const b = await markDerivedMedia(conf("production"), png(), { original: png(), action: "c2pa.converted" });
    for (const m of [a, b]) {
      expect(bytes(m.data)).toEqual(PLAIN_PNG);
      expect(m).toEqual({ data: m.data, marks: { xmp: false, c2pa: false }, credentials: "none", came: null });
    }
    expect(lines).toEqual([]);
  });

  it("said to be AI-made is refused in production, also a kind nothing can sign", async () => {
    const test = await markDerivedMedia(conf(), png(), {
      original: null,
      action: "c2pa.resized.proportional",
      ai: true,
    });
    expect(test).toMatchObject({ marks: { xmp: false, c2pa: false }, credentials: "none", came: null });
    expect(
      await refusal(
        markDerivedMedia(conf("production"), png(), { original: null, action: "c2pa.repackaged", ai: true }),
      ),
    ).toEqual({ ...REFUSED, reason: NO_LIBRARY });
    expect(
      await refusal(
        markDerivedMedia(conf("production"), webp(), { original: null, action: "c2pa.converted", ai: true }),
      ),
    ).toEqual({ ...REFUSED, reason: UNSIGNABLE });
    const dir = temp("provenance-pin-derived-");
    writeFileSync(join(dir, "original.png"), png());
    const sound = await markDerivedMedia(conf(), wav(), {
      original: { path: join(dir, "original.png") },
      action: "c2pa.transcoded",
      ai: true,
    });
    expect(bytes(sound.data)).toEqual(WAV);
    expect(lines).toEqual([
      line({ ...derived }),
      line({ ...derived, outcome: "refused", mode: "production" }),
      line({
        ...derived,
        outcome: "refused",
        mode: "production",
        reason: UNSIGNABLE,
        mediaType: "image/webp",
        bytes: 64,
      }),
      line({ ...derived, mediaType: "audio/wav", bytes: 3244 }),
    ]);
  });
});

describe("files where they lie", () => {
  const dir = temp("provenance-pin-disk-");
  const disk = (name: string, data: Buffer) => {
    writeFileSync(join(dir, name), data);
    return join(dir, name);
  };
  const UNSIGNED = { signed: null, credentials: "none", came: null, ai: true };

  it("requires a supported format and credentials for AI files on disk in production", async () => {
    expect(await markAiFile(conf(), disk("a.png", png()), join(dir, "a.out"), cover)).toEqual(UNSIGNED);
    expect(await refusal(markAiFile(conf("production"), disk("b.png", png()), join(dir, "b.out"), cover))).toEqual({
      ...REFUSED,
      reason: NOT_READ,
    });
    expect(await refusal(markAiFile(conf("production"), disk("c.webp", webp()), join(dir, "c.out"), cover))).toEqual({
      ...REFUSED,
      reason: UNSIGNABLE,
    });
    expect(existsSync(join(dir, "c.out"))).toBe(false);
    // On disk a file that may carry a manifest is no different: the library alone reads it.
    expect(await markAiFile(conf(), disk("d.png", signedish()), join(dir, "d.out"), cover)).toEqual(UNSIGNED);
    expect(existsSync(join(dir, "a.out"))).toBe(false);
    expect(lines).toEqual([
      line({ reason: NOT_READ }),
      line({ reason: NOT_READ, outcome: "refused", mode: "production" }),
      line({ reason: UNSIGNABLE, mode: "production", mediaType: "image/webp", bytes: 64, outcome: "refused" }),
      line({ reason: NOT_READ, bytes: 82 }),
    ]);
  });

  it("rejects unsupported production formats even when an upload or derivative does not claim AI", async () => {
    const cfg = conf("production");
    const data = webp();
    const source = disk("unsupported.webp", data);
    const out = join(dir, "unsupported.out");
    for (const result of [
      () => markUploadedMedia(cfg, data, { declaredAi: false }),
      () => markDerivedMedia(cfg, data, { original: null, action: "c2pa.converted" }),
      () => markUploadedFile(cfg, source, out, { declaredAi: false }),
    ])
      expect(await refusal(result())).toEqual({ ...REFUSED, reason: UNSIGNABLE });
    expect(lines.map(({ kind, outcome, reason }) => [kind, outcome, reason])).toEqual([
      ["upload", "refused", UNSIGNABLE],
      ["derived", "refused", UNSIGNABLE],
      ["upload", "refused", UNSIGNABLE],
    ]);
    expect(existsSync(out)).toBe(false);
  });

  it("an upload and a derived one", async () => {
    const upload = { kind: "upload" as const, generator: "uploaded" };
    const derived = { kind: "derived" as const, generator: "derived" };
    expect(
      await markUploadedFile(conf("production"), disk("e.png", signedish()), join(dir, "e.out"), { declaredAi: false }),
    ).toEqual({ signed: null, credentials: "none", came: null, ai: false });
    expect(
      await refusal(
        markUploadedFile(conf("production"), disk("f.jpg", jpeg()), join(dir, "f.out"), { declaredAi: true }),
      ),
    ).toEqual({ ...REFUSED, reason: NOT_READ });
    expect(await markDerivedFile(conf(), disk("g.wav", wav()), join(dir, "g.out"), [disk("h.png", png())])).toEqual(
      UNSIGNED,
    );
    expect(await refusal(markDerivedFile(conf("production"), disk("i.mp3", head("ID3")), join(dir, "i.out")))).toEqual({
      ...REFUSED,
      reason: NOT_READ,
    });
    expect(lines).toEqual([
      line({
        ...upload,
        reason: NOT_READ,
        outcome: "refused",
        mode: "production",
        mediaType: "image/jpeg",
        bytes: 107,
      }),
      line({ ...derived, reason: NOT_READ, mediaType: "audio/wav", bytes: 3244 }),
      line({
        ...derived,
        reason: NOT_READ,
        outcome: "refused",
        mode: "production",
        mediaType: "audio/mpeg",
        bytes: 64,
      }),
    ]);
  });
});
