import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { PDFDocument, StandardFonts } from "pdf-lib";
import {
  inspectCredentials,
  markAiMedia,
  markDerivedFile,
  markDerivedMedia,
  markUploadedMedia,
  type ContentCredentialsConfig,
} from "./provenance.js";
import { writeFile } from "node:fs/promises";

/**
 * The signer's self-test (ADR 0367): one small made-up file of each kind the platform signs, put
 * through the same marking as AI media and read back as a verifier would read it. For the console's
 * Content Credentials page: to see that signing works with the settings as they are, and to have
 * files to hand to a verifier or to C2PA's conformance tool.
 *
 * Pictures and sound that need an encoder come from ffmpeg's own test sources (a colour, a tone);
 * nothing is read from anywhere, so the input guard for uploads (media/ffmpeg.ts) has nothing to guard.
 */
export const SELF_TEST_FORMATS = ["png", "jpeg", "mp4", "mp3", "wav", "pdf"] as const;
/**
 * Besides a file of each kind made by AI (`c2pa.created`), the two manifests that open an existing
 * file (ADR 0372): an upload its uploader calls AI-made, and a file derived from a signed one.
 */
// A cut of sound is made as MP3 (ADR 0426): MPEG-4 audio is read, not signed, so there is no M4A sample.
export const SELF_TEST_SAMPLES = [...SELF_TEST_FORMATS, "png-upload", "jpeg-derived", "mp4-cut", "mp3-cut"] as const;
export type SelfTestFormat = (typeof SELF_TEST_SAMPLES)[number];

export interface SelfTestFile {
  format: SelfTestFormat;
  mediaType: string;
  data: Buffer | null;
  outcome: string | null;
  state: string | null;
  signer: string | null;
  saysAi: boolean | null;
  timeStamped: boolean | null;
  version: string | null;
  error: string | null;
}

const MEDIA_TYPES: Record<SelfTestFormat, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  mp4: "video/mp4",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  pdf: "application/pdf",
  "png-upload": "image/png",
  "jpeg-derived": "image/jpeg",
  "mp4-cut": "video/mp4",
  "mp3-cut": "audio/mpeg",
};

/** A 160 × 90 picture in one colour. */
function png(rgb: [number, number, number] = [30, 58, 138]): Buffer {
  const crc = (b: Buffer) => {
    let c = -1;
    for (const x of b) {
      c ^= x;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return (c ^ -1) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([length, body, sum]);
  };
  const width = 160,
    height = 90;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array.from({ length: width }, () => Buffer.from(rgb)))]);
  const rows = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** One second of a 440 Hz tone, 16 bit mono at 8 kHz. */
function wav(): Buffer {
  const rate = 8000,
    samples = rate;
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++)
    data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 8000), i * 2);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8, "latin1");
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36, "latin1");
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

async function pdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle("Content Credentials self-test");
  const page = doc.addPage([420, 200]);
  page.drawText("Content Credentials self-test", {
    x: 36,
    y: 120,
    size: 18,
    font: await doc.embedFont(StandardFonts.Helvetica),
  });
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

/** How long one ffmpeg run of the self-test may take before it is stopped. */
export const FFMPEG_SECONDS = 60;

/** One ffmpeg run of the self-test, stopped after FFMPEG_SECONDS like every other. */
export function runFfmpeg(args: string[], out: string, seconds = FFMPEG_SECONDS): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const child = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", ...args, "-y", out], {
      stdio: ["ignore", "ignore", "pipe"],
    });
    let err = "";
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      child.kill("SIGKILL");
    }, seconds * 1000);
    child.stderr.on("data", (d: Buffer) => {
      if (err.length < 2000) err += d.toString("utf8");
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new Error(`ffmpeg isn't here to make the test file (${e.message})`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0 && !late) resolve();
      else
        reject(
          new Error(
            late
              ? `ffmpeg took longer than ${seconds} s to make the test file and was stopped`
              : `ffmpeg could not make the test file: ${err.trim().slice(0, 300) || `exit ${code}`}`,
          ),
        );
    });
  });
}

/** Has ffmpeg make a file from its own test sources and reads it. */
async function encoded(args: string[], name: string): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), "cc-self-test-"));
  try {
    const out = join(dir, name);
    await runFfmpeg(args, out);
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const SOURCES: Record<(typeof SELF_TEST_FORMATS)[number], () => Promise<Buffer>> = {
  png: async () => png(),
  jpeg: () => encoded(["-f", "lavfi", "-i", "color=c=0x1e3a8a:s=320x180", "-frames:v", "1"], "test.jpg"),
  mp4: () =>
    encoded(
      [
        "-f",
        "lavfi",
        "-i",
        "testsrc=size=320x180:rate=25:duration=1",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=1",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-shortest",
        "-movflags",
        "+faststart",
      ],
      "test.mp4",
    ),
  mp3: () =>
    encoded(["-f", "lavfi", "-i", "sine=frequency=440:duration=1", "-c:a", "libmp3lame", "-b:a", "64k"], "test.mp3"),
  wav: async () => wav(),
  pdf,
};

/** The generator's version in the active manifest, read from the file as text where it stands plain. */
const versionIn = (data: Buffer): string | null =>
  /\d+\.\d+\.\d+\+(?:[0-9a-f]{12}|dev)/.exec(data.toString("latin1"))?.[0] ?? null;

/**
 * How each sample is made and marked: the AI-made kinds as AI media; an upload of a picture of
 * another colour, called AI-made by its uploader; a JPEG converted from the signed PNG of this run.
 */
/** A cut of the run's signed video or sound, as the media pipeline makes one (ADR 0385, 0426): the recording as the parent. */
async function cut(config: ContentCredentialsConfig, signed: Buffer, ext: "mp4" | "mp3") {
  const dir = await mkdtemp(join(tmpdir(), "cc-self-test-cut-"));
  try {
    const original = join(dir, `original.${ext}`),
      trimmed = join(dir, `cut.${ext}`);
    await writeFile(original, signed);
    await runFfmpeg(["-i", original, "-t", "0.5", "-c", "copy"], trimmed);
    const marked = await markDerivedFile(config, trimmed, join(dir, `signed.${ext}`), [original]);
    return { data: await readFile(marked.signed ?? trimmed), credentials: marked.credentials };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function sample(
  config: ContentCredentialsConfig,
  format: SelfTestFormat,
  signedPng: () => Buffer | null,
  signedMp4: () => Buffer | null,
  signedMp3: () => Buffer | null,
) {
  if (format === "png-upload") return markUploadedMedia(config, png([20, 120, 90]), { declaredAi: true });
  if (format === "jpeg-derived") {
    const original = signedPng();
    if (!original) throw new Error("the signed PNG of this run is missing, so nothing can be derived from it");
    return markDerivedMedia(config, await SOURCES.jpeg(), { original, action: "c2pa.converted", ai: true });
  }
  if (format === "mp4-cut") {
    const original = signedMp4();
    if (!original) throw new Error("the signed MP4 of this run is missing, so nothing can be cut from it");
    return cut(config, original, "mp4");
  }
  if (format === "mp3-cut") {
    const original = signedMp3();
    if (!original) throw new Error("the signed MP3 of this run is missing, so nothing can be cut from it");
    return cut(config, original, "mp3");
  }
  return markAiMedia(config, await SOURCES[format](), { generator: "Self-test", kind: "selfTest" });
}

/** Makes, signs and reads back one file of each kind. A kind that fails says why; the others still run. */
export async function selfTest(config: ContentCredentialsConfig): Promise<SelfTestFile[]> {
  const files: SelfTestFile[] = [];
  const signedPng = () => files.find((f) => f.format === "png" && f.outcome === "ours")?.data ?? null;
  const signedMp4 = () => files.find((f) => f.format === "mp4" && f.outcome === "ours")?.data ?? null;
  const signedMp3 = () => files.find((f) => f.format === "mp3" && f.outcome === "ours")?.data ?? null;
  for (const format of SELF_TEST_SAMPLES) {
    const file: SelfTestFile = {
      format,
      mediaType: MEDIA_TYPES[format],
      data: null,
      outcome: null,
      state: null,
      signer: null,
      saysAi: null,
      timeStamped: null,
      version: null,
      error: null,
    };
    try {
      const marked = await sample(config, format, signedPng, signedMp4, signedMp3);
      file.data = marked.data;
      file.outcome = marked.credentials;
      const seen = await inspectCredentials(config, marked.data);
      if (seen)
        Object.assign(file, {
          state: seen.state,
          signer: seen.signer,
          saysAi: seen.ai,
          timeStamped: seen.timeStamped ?? false,
        });
      file.version = versionIn(marked.data);
    } catch (err) {
      file.outcome ??= (err as Error).name === "ContentCredentialsUnavailable" ? "refused" : null;
      file.error = (err as Error).message.slice(0, 500);
    }
    files.push(file);
  }
  return files;
}
