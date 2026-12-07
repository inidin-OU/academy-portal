import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  ContentCredentialsUnavailable,
  mediaType,
  inspectCredentials,
  inspectCredentialsFile,
  markAiFile,
  markAiMedia,
  markAiStream,
  markDerivedFile,
  markDerivedMedia,
  markUploadedFile,
  markUploadedMedia,
  recordContentCredentials,
  resetContentCredentials,
  TRAINED_ALGORITHMIC_MEDIA,
  type ContentCredentialsLine,
} from "../src/media/provenance.js";
import { TEST_C2PA_CHAIN, TEST_C2PA_KEY } from "./fixtures/c2pa-test-ca.js";

/**
 * Files people upload and files the portal makes from other files (ADR 0317): a file that comes
 * with Content Credentials keeps them; one its uploader calls AI-made is signed, saying what is
 * true; a file made from a signed one gets the portal's signature with the original as its parent.
 */

function png(shade = 30): Buffer {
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
  const rows = Buffer.concat(
    Array.from({ length: 4 }, () => Buffer.from([0, ...Array(4).fill([shade, 58, 138]).flat()])),
  );
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
const jpeg = () => readFileSync(new URL("./fixtures/sample.jpg", import.meta.url));

const off = { cert: null, key: null, alg: "es256" as const, tsaUrl: null, socket: null, stored: null };
const lines: ContentCredentialsLine[] = [];
beforeEach(() => {
  lines.length = 0;
  resetContentCredentials();
  recordContentCredentials((line) => lines.push(line));
});
afterAll(() => {
  recordContentCredentials(null);
  resetContentCredentials();
});

describe("an upload where nothing can be signed", () => {
  it("is passed on as it is; what its uploader says still counts", async () => {
    const file = png();
    const plain = await markUploadedMedia({ contentCredentials: off }, file, { declaredAi: false });
    expect(plain).toMatchObject({ ai: false, credentials: "none" });
    expect(plain.data.equals(file)).toBe(true);
    expect(lines).toHaveLength(0);

    const said = await markUploadedMedia({ contentCredentials: off }, file, { declaredAi: true });
    expect(said).toMatchObject({ ai: true, credentials: "none" });
    expect(said.data.equals(file)).toBe(true);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ kind: "upload", outcome: "none" });
    expect(lines[0]!.reason).toBeTruthy();
  });

  it("isn't taken in production when its uploader calls it AI-made", async () => {
    await expect(
      markUploadedMedia({ contentCredentials: { ...off, mode: "production" } }, png(), { declaredAi: true }),
    ).rejects.toBeInstanceOf(ContentCredentialsUnavailable);
    expect(lines[0]).toMatchObject({ kind: "upload", outcome: "refused" });
    // What nobody calls AI-made goes through in production too.
    expect(
      (await markUploadedMedia({ contentCredentials: { ...off, mode: "production" } }, png(), { declaredAi: false }))
        .ai,
    ).toBe(false);
  });
});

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
describe.skipIf(!loads)("uploads and derived files, with signing", () => {
  const dir = mkdtempSync(join(tmpdir(), "c2pa-up-"));
  writeFileSync(join(dir, "chain.pem"), TEST_C2PA_CHAIN);
  writeFileSync(join(dir, "key.pem"), TEST_C2PA_KEY);
  writeFileSync(
    join(dir, "anchors.pem"),
    TEST_C2PA_CHAIN.slice(TEST_C2PA_CHAIN.indexOf("-----BEGIN CERTIFICATE-----", 10)),
  );
  const config = {
    contentCredentials: {
      ...off,
      cert: join(dir, "chain.pem"),
      key: join(dir, "key.pem"),
      trustAnchors: join(dir, "anchors.pem"),
    },
  };
  /** Where a run keeps its signed files for a look with a verifier (C2PA_SAMPLES_DIR). */
  const keep = (name: string, data: Buffer) => {
    const out = process.env.C2PA_SAMPLES_DIR;
    if (!out) return;
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, name), data);
  };
  const manifest = async (data: Buffer, type: string) => {
    const { Reader } = await import("@contentauth/c2pa-node");
    const store = (await Reader.fromAsset({ buffer: data, mimeType: type }))!.json() as {
      active_manifest: string;
      manifests: Record<
        string,
        {
          title?: string;
          ingredients?: {
            relationship: string;
            active_manifest?: string;
            digital_source_type?: string;
            label?: string;
          }[];
          assertions?: {
            label: string;
            created?: boolean;
            data: {
              actions?: { action: string; digitalSourceType?: string }[];
              allActionsIncluded?: boolean;
              "Iptc4xmpExt:DigitalSourceType"?: string;
            };
          }[];
        }
      >;
    };
    return { store, active: store.manifests[store.active_manifest]! };
  };

  it("signs an upload its uploader calls AI-made, saying only what is true", async () => {
    const file = png();
    const marked = await markUploadedMedia(config, file, { declaredAi: true });
    keep("upload-declared-ai.png", marked.data);
    expect(marked).toMatchObject({ ai: true, credentials: "ours" });
    expect(await inspectCredentials(config, marked.data)).toMatchObject({ state: "trusted", ai: true });
    const { active } = await manifest(marked.data, "image/png");
    expect(active.title).toBe("Uploaded file");
    // The portal opened the file: it is the parent. It doesn't say it made it.
    const actions = active.assertions!.find((a) => a.label.startsWith("c2pa.actions"))!;
    expect(actions.created).toBe(true);
    expect(actions.data.allActionsIncluded).toBe(true);
    expect(actions.data.actions!.map((a) => a.action)).toEqual(["c2pa.opened"]);
    expect(actions.data.actions![0]!.digitalSourceType).toBeUndefined();
    expect(active.ingredients!.map((i) => i.relationship)).toEqual(["parentOf"]);
    // What the uploader said is kept as told, not as the portal's own statement.
    const told = active.assertions!.find((a) => a.label.startsWith("c2pa.metadata"))!;
    expect(told.created).not.toBe(true);
    expect(told.data["Iptc4xmpExt:DigitalSourceType"]).toBe(TRAINED_ALGORITHMIC_MEDIA);
    expect(lines).toEqual([
      expect.objectContaining({ kind: "upload", outcome: "ours", came: expect.objectContaining({ state: "none" }) }),
    ]);
  });

  it("leaves an upload without a word about AI alone, and keeps no line of it", async () => {
    const file = jpeg();
    const marked = await markUploadedMedia(config, file, { declaredAi: false });
    expect(marked.data.equals(file)).toBe(true);
    expect(marked).toMatchObject({ ai: false, credentials: "none" });
    expect(lines).toHaveLength(0);
  });

  it("keeps the credentials an upload comes with, and learns from them that it is AI-made", async () => {
    // A picture a model made elsewhere, signed there; uploaded without a word.
    const signedElsewhere = (await markAiMedia(config, png(77), { generator: "FLUX.2 [pro]", kind: "cover" })).data;
    lines.length = 0;
    const marked = await markUploadedMedia(config, signedElsewhere, { declaredAi: false });
    expect(marked.data.equals(signedElsewhere)).toBe(true);
    expect(marked).toMatchObject({ ai: true, credentials: "provider" });
    expect(lines).toEqual([
      expect.objectContaining({
        kind: "upload",
        outcome: "provider",
        came: expect.objectContaining({ state: "trusted", ai: true }),
      }),
    ]);
  });

  it("signs a file made from a signed one, with the original and its manifest as the parent", async () => {
    const original = (await markAiMedia(config, png(), { generator: "OpenAI GPT Image", kind: "slide" })).data;
    lines.length = 0;
    // Another form of the same picture: here simply another picture's bytes, as a conversion would give.
    const converted = jpeg();
    const marked = await markDerivedMedia(config, converted, { original, action: "c2pa.converted" });
    keep("derived-from-signed.jpg", marked.data);
    expect(marked.credentials).toBe("ours");
    // Still AI-made for whoever reads it: the original's manifest is inside.
    expect(await inspectCredentials(config, marked.data)).toMatchObject({ state: "trusted", ai: true });
    const { store, active } = await manifest(marked.data, "image/jpeg");
    expect(Object.keys(store.manifests)).toHaveLength(2);
    expect(
      active.assertions!.find((a) => a.label.startsWith("c2pa.actions"))!.data.actions!.map((a) => a.action),
    ).toEqual(["c2pa.opened", "c2pa.converted"]);
    expect(active.ingredients![0]).toMatchObject({ relationship: "parentOf" });
    expect(active.ingredients![0]!.active_manifest).toBeTruthy();
    expect(lines).toEqual([
      expect.objectContaining({
        kind: "derived",
        outcome: "ours",
        came: expect.objectContaining({ state: "trusted", ai: true }),
      }),
    ]);
    // The original's manifest was checked against the trust anchors while it was taken in, and says so (ADR 0417).
    const recorded =
      (
        active.ingredients![0] as { validation_results?: { activeManifest?: { success?: { code: string }[] } } }
      ).validation_results?.activeManifest?.success?.map((x) => x.code) ?? [];
    expect(recorded).toContain("signingCredential.trusted");
  });

  it("signs a file made from an unsigned AI file as AI-made, and leaves a file made from anything else alone", async () => {
    const unsigned = png();
    const known = await markDerivedMedia(config, jpeg(), { original: unsigned, action: "c2pa.transcoded", ai: true });
    expect(known.credentials).toBe("ours");
    expect(await inspectCredentials(config, known.data)).toMatchObject({ state: "trusted", ai: true });
    lines.length = 0;
    const file = jpeg();
    const other = await markDerivedMedia(config, file, { original: unsigned, action: "c2pa.transcoded" });
    expect(other.data.equals(file)).toBe(true);
    expect(other.credentials).toBe("none");
    expect(lines).toHaveLength(0);
  });

  it("reads and signs files where they lie, as it does in memory (ADR 0320)", async () => {
    const at = (name: string) => join(dir, name);
    writeFileSync(at("upload.png"), png(11));
    // Nobody says anything, the file carries nothing: left alone, no line.
    expect(await markUploadedFile(config, at("upload.png"), at("upload.signed"), { declaredAi: false })).toMatchObject({
      signed: null,
      ai: false,
      credentials: "none",
    });
    expect(existsSync(at("upload.signed"))).toBe(false);
    expect(lines).toHaveLength(0);
    // Its uploader calls it AI-made: signed into the place asked for, the upload as the parent.
    const said = await markUploadedFile(config, at("upload.png"), at("upload.signed"), { declaredAi: true });
    expect(said).toMatchObject({ signed: at("upload.signed"), ai: true, credentials: "ours" });
    expect(await inspectCredentialsFile(config, at("upload.signed"))).toMatchObject({ state: "trusted", ai: true });
    const { active } = await manifest(readFileSync(at("upload.signed")), "image/png");
    expect(
      active.assertions!.find((a) => a.label.startsWith("c2pa.actions"))!.data.actions!.map((a) => a.action),
    ).toEqual(["c2pa.opened"]);
    expect(active.ingredients!.map((i) => i.relationship)).toEqual(["parentOf"]);
    keep("upload-declared-ai-on-disk.png", readFileSync(at("upload.signed")));
    // The signed file, uploaded again without a word: its credentials stay and say it.
    expect(
      await markUploadedFile(config, at("upload.signed"), at("again.signed"), { declaredAi: false }),
    ).toMatchObject({ signed: null, ai: true, credentials: "provider" });
    // A provider's file and a cut, on disk.
    writeFileSync(at("video.png"), png(12));
    expect(
      await markAiFile(config, at("video.png"), at("video.signed"), { generator: "HeyGen", kind: "avatarVideo" }),
    ).toMatchObject({ credentials: "ours", ai: true });
    expect(await markDerivedFile(config, at("video.png"), at("cut.signed"))).toMatchObject({
      credentials: "ours",
      ai: true,
    });
    expect(await inspectCredentialsFile(config, at("cut.signed"))).toMatchObject({ state: "trusted", ai: true });
    expect(lines.map((l) => `${l.kind}:${l.outcome}`)).toEqual([
      "upload:ours",
      "upload:provider",
      "avatarVideo:ours",
      "derived:ours",
    ]);
    // Production refuses declared AI media whose format cannot carry the required signature.
    writeFileSync(
      at("picture.webp"),
      Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4, 1), Buffer.from("WEBPVP8 "), Buffer.alloc(16)]),
    );
    await expect(
      markUploadedFile(
        { contentCredentials: { ...config.contentCredentials, mode: "production" } },
        at("picture.webp"),
        at("picture.signed"),
        { declaredAi: true },
      ),
    ).rejects.toMatchObject({ code: "content_credentials_unavailable", reason: "this kind of file can not be signed" });
  });

  it("marks a provider's stream as before", async () => {
    const chunks: Buffer[] = [];
    for await (const chunk of await markAiStream(config, Readable.from([png(13)]), {
      generator: "Synthesia",
      kind: "avatarVideo",
    }))
      chunks.push(chunk as Buffer);
    expect(await inspectCredentials(config, Buffer.concat(chunks))).toMatchObject({ state: "trusted", ai: true });
  });

  /** A one-page PDF, as small as one can be. */
  function pdf(): Buffer {
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>",
    ];
    let text = "%PDF-1.7\n";
    const at: number[] = [];
    objects.forEach((o, i) => {
      at.push(text.length);
      text += `${i + 1} 0 obj\n${o}\nendobj\n`;
    });
    const xref = text.length;
    text += `xref\n0 4\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(text, "latin1");
  }

  it("signs a PDF like a picture (ADR 0362)", async () => {
    const made = await markAiMedia(config, pdf(), { generator: "OpenAI GPT", kind: "upload" });
    keep("ai-made.pdf", made.data);
    expect(made.credentials).toBe("ours");
    expect(made.data.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(await inspectCredentials(config, made.data)).toMatchObject({ state: "trusted", ai: true });
    // An uploaded PDF its uploader calls AI-made: the portal opened it, and was told.
    const said = await markUploadedMedia(config, pdf(), { declaredAi: true });
    keep("upload-declared-ai.pdf", said.data);
    expect(said).toMatchObject({ ai: true, credentials: "ours" });
    const { active } = await manifest(said.data, "application/pdf");
    expect(
      active.assertions!.find((a) => a.label.startsWith("c2pa.actions"))!.data.actions!.map((a) => a.action),
    ).toEqual(["c2pa.opened"]);
    // Signed elsewhere and uploaded without a word: it stays as it is, and counts.
    const again = await markUploadedMedia(config, made.data, { declaredAi: false });
    expect(again.data.equals(made.data)).toBe(true);
    expect(again).toMatchObject({ ai: true, credentials: "provider" });
  });

  it("writes compressed manifests where the format allows them, and plain ones when switched off (ADR 0362)", async () => {
    const BROB = Buffer.from("brob", "latin1");
    const info = { generator: "OpenAI GPT Image", kind: "cover" } as const;
    const picture = (await markAiMedia(config, png(21), info)).data;
    keep("compressed.png", picture);
    expect(picture.includes(BROB)).toBe(true);
    expect(await inspectCredentials(config, picture)).toMatchObject({ state: "trusted", ai: true });
    const photo = (await markAiMedia(config, jpeg(), info)).data;
    keep("compressed.jpg", photo);
    expect(photo.includes(BROB)).toBe(true);
    expect(await inspectCredentials(config, photo)).toMatchObject({ state: "trusted", ai: true });
    // Switched off: the same picture, with a plain manifest, larger by about as much again.
    resetContentCredentials();
    recordContentCredentials((line) => lines.push(line));
    const plain = (
      await markAiMedia({ contentCredentials: { ...config.contentCredentials, compress: false } }, png(21), info)
    ).data;
    expect(plain.includes(BROB)).toBe(false);
    expect(plain.length).toBeGreaterThan(picture.length);
    expect(await inspectCredentials(config, plain)).toMatchObject({ state: "trusted", ai: true });
  });
  it("opens the original of a derived file as its parent, also one without a manifest, which then says it is AI-made (ADR 0385)", async () => {
    const unsigned = png(40);
    const marked = await markDerivedMedia(config, jpeg(), { original: unsigned, action: "c2pa.transcoded", ai: true });
    const { active } = await manifest(marked.data, "image/jpeg");
    expect(
      active.assertions!.find((a) => a.label.startsWith("c2pa.actions"))!.data.actions!.map((a) => a.action),
    ).toEqual(["c2pa.opened", "c2pa.transcoded"]);
    // The action that made it names the original too (C2PA 2.4 allows it for transcoded, ADR 0417).
    expect(
      (
        active.assertions!.find((a) => a.label.startsWith("c2pa.actions"))!.data.actions![1] as {
          parameters?: { ingredients?: unknown[] };
        }
      ).parameters?.ingredients,
    ).toHaveLength(1);
    expect(
      active.assertions!.find((a) => a.label.startsWith("c2pa.actions"))!.data.actions![0]!.digitalSourceType,
    ).toBeUndefined();
    expect(active.ingredients).toEqual([
      expect.objectContaining({ relationship: "parentOf", digital_source_type: TRAINED_ALGORITHMIC_MEDIA }),
    ]);
    expect(await inspectCredentials(config, marked.data)).toMatchObject({ state: "trusted", ai: true });
    // The original where it lies (a film): the same.
    writeFileSync(join(dir, "original.png"), png(41));
    const fromFile = await markDerivedMedia(config, jpeg(), {
      original: { path: join(dir, "original.png") },
      action: "c2pa.transcoded",
      ai: true,
    });
    expect((await manifest(fromFile.data, "image/jpeg")).active.ingredients![0]).toMatchObject({
      relationship: "parentOf",
    });
  });

  it("cuts recordings into a file opened from the first, the others placed in, edited by hand (ADR 0385)", async () => {
    const at = (name: string) => join(dir, name);
    // Two recordings: one with Content Credentials of its own, one without.
    writeFileSync(
      at("first.png"),
      (await markAiMedia(config, png(50), { generator: "HeyGen", kind: "avatarVideo" })).data,
    );
    writeFileSync(at("second.png"), png(51));
    writeFileSync(at("cut.png"), png(52));
    const marked = await markDerivedFile(config, at("cut.png"), at("cut.signed.png"), [
      at("first.png"),
      at("second.png"),
    ]);
    expect(marked).toMatchObject({ credentials: "ours", ai: true });
    const { store, active } = await manifest(readFileSync(at("cut.signed.png")), "image/png");
    const actions = active.assertions!.find((a) => a.label.startsWith("c2pa.actions"))!.data.actions!;
    expect(actions.map((a) => a.action)).toEqual(["c2pa.opened", "c2pa.placed", "c2pa.edited"]);
    expect(actions[2]!.digitalSourceType).toBe("http://cv.iptc.org/newscodes/digitalsourcetype/humanEdits");
    expect(active.ingredients!.map((i) => i.relationship)).toEqual(["parentOf", "componentOf"]);
    // The signed recording keeps its manifest inside; the unsigned one says it is AI-made.
    expect(active.ingredients![0]!.active_manifest).toBeTruthy();
    expect(active.ingredients![1]).toMatchObject({ digital_source_type: TRAINED_ALGORITHMIC_MEDIA });
    expect(Object.keys(store.manifests)).toHaveLength(2);
    expect(await inspectCredentialsFile(config, at("cut.signed.png"))).toMatchObject({ state: "trusted", ai: true });
  });

  it("takes a signed file in as the parent of its own manifest only when switched on (ADR 0385)", async () => {
    const provider = (await markAiMedia(config, png(60), { generator: "OpenAI GPT Image", kind: "cover" })).data;
    lines.length = 0;
    // Off (the default): passed on as it came.
    const passed = await markAiMedia(config, provider, { generator: "OpenAI GPT Image", kind: "cover" });
    expect(passed.data.equals(provider)).toBe(true);
    expect(passed.credentials).toBe("provider");
    // On: opened as the parent, the provider's manifest inside, the portal's on top.
    const on = { contentCredentials: { ...config.contentCredentials, ingestSigned: true } };
    const taken = await markAiMedia(on, provider, { generator: "OpenAI GPT Image", kind: "cover" });
    expect(taken.credentials).toBe("ours");
    const { store, active } = await manifest(taken.data, "image/png");
    expect(
      active.assertions!.find((a) => a.label.startsWith("c2pa.actions"))!.data.actions!.map((a) => a.action),
    ).toEqual(["c2pa.opened"]);
    expect(active.ingredients![0]).toMatchObject({ relationship: "parentOf" });
    expect(active.ingredients![0]!.active_manifest).toBeTruthy();
    expect(Object.keys(store.manifests)).toHaveLength(2);
    expect(await inspectCredentials(config, taken.data)).toMatchObject({ state: "trusted", ai: true });
    // Uploads too, in memory and where they lie.
    expect((await markUploadedMedia(on, provider, { declaredAi: false })).credentials).toBe("ours");
    writeFileSync(join(dir, "signed-upload.png"), provider);
    expect(
      await markUploadedFile(on, join(dir, "signed-upload.png"), join(dir, "signed-upload.out.png"), {
        declaredAi: false,
      }),
    ).toMatchObject({ credentials: "ours", signed: join(dir, "signed-upload.out.png") });
  });

  it("tells MPEG-4 audio from video, reads it and leaves it unsigned (ADR 0385, 0426)", async () => {
    const out = join(dir, "tone.m4a");
    try {
      execFileSync("ffmpeg", [
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=1",
        "-c:a",
        "aac",
        "-y",
        out,
      ]);
    } catch {
      return; // No ffmpeg on this machine.
    }
    const audio = readFileSync(out);
    expect(mediaType(audio)).toBe("audio/mp4");
    // Read like any file that may come signed: the record lists MPEG-4 audio under validate.
    expect(await inspectCredentials(config, audio)).toMatchObject({ state: "none" });
    // Not signed: the record doesn't list it under generate, so the platform makes sound as MP3 or WAV.
    const marked = await markAiMedia(config, audio, { generator: "OpenAI gpt-4o-mini-tts", kind: "lessonAudio" });
    expect(marked.credentials).toBe("none");
  });
});
