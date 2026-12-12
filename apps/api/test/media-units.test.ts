import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { parseCaptions } from "../src/media/captions.js";
import { generateChapters, titleFrom } from "../src/media/chapters.js";
import { lastTimestamp, renditionsFor, timeSpan } from "../src/media/ffmpeg.js";
import { textSearchConfig } from "../src/media/language.js";
import { signMediaToken, verifyMediaToken } from "../src/media/tokens.js";
import { LocalDiskStore, TooLargeError } from "../src/storage/store.js";
import { fixedPurposeKey } from "../src/crypto/purpose-keys.js";

describe("parseCaptions", () => {
  it("parses WebVTT, skipping header, notes, styles and cue settings", () => {
    const vtt = `﻿WEBVTT - lecture

NOTE produced by hand

STYLE
::cue { color: lime }

intro
00:00:01.000 --> 00:00:04.500 align:start position:10%
Welcome to <b>Kubernetes</b> networking.

00:01:02.250 --> 00:01:05.000
<v Speaker>Services &amp; Ingress</v>
next line
`;
    expect(parseCaptions(vtt)).toEqual([
      { startMs: 1000, endMs: 4500, text: "Welcome to Kubernetes networking." },
      { startMs: 62250, endMs: 65000, text: "Services & Ingress next line" },
    ]);
  });

  it("parses SRT with comma decimals and CRLF line endings", () => {
    const srt = "1\r\n00:00:00,500 --> 00:00:02,000\r\nHello\r\n\r\n2\r\n01:00:00,000 --> 01:00:01,000\r\nLater\r\n";
    expect(parseCaptions(srt)).toEqual([
      { startMs: 500, endMs: 2000, text: "Hello" },
      { startMs: 3_600_000, endMs: 3_601_000, text: "Later" },
    ]);
  });

  it("ignores empty and inverted cues", () => {
    expect(
      parseCaptions("WEBVTT\n\n00:00:05.000 --> 00:00:01.000\nbackwards\n\n00:00:01.000 --> 00:00:02.000\n<i></i>\n"),
    ).toEqual([]);
  });
});

describe("generateChapters", () => {
  const seg = (s: number, e: number, text: string) => ({ startMs: s * 1000, endMs: e * 1000, text });

  it("returns nothing without a transcript", () => {
    expect(generateChapters([], 60_000)).toEqual([]);
  });

  it("covers the whole video contiguously and cuts at pauses", () => {
    const segments = [];
    // 10 minutes of speech in 10 s segments, with a 3 s pause every 2 minutes.
    for (let t = 0; t < 600; t += 10)
      segments.push(seg(t, t + (t % 120 === 110 ? 7 : 10), `Topic ${Math.floor(t / 120)} part ${t}.`));
    const chapters = generateChapters(segments, 600_000);
    expect(chapters.length).toBeGreaterThanOrEqual(4);
    expect(chapters[0]!.startMs).toBe(0);
    expect(chapters.at(-1)!.endMs).toBe(600_000);
    for (let i = 1; i < chapters.length; i++) expect(chapters[i]!.startMs).toBe(chapters[i - 1]!.endMs);
    expect(chapters.every((c) => c.startMs % 120_000 === 0)).toBe(true);
    expect(chapters[1]!.title).toBe("Topic 1 part 120");
  });
});

describe("titleFrom", () => {
  it("uses the first sentence, shortened at a word boundary", () => {
    expect(titleFrom("Pods share a network namespace. Then services.")).toBe("Pods share a network namespace");
    const long = titleFrom("This is a very long first sentence that keeps going well beyond the sixty character limit");
    expect(long.length).toBeLessThanOrEqual(61);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("renditionsFor", () => {
  it("never upscales and always yields at least one rendition", () => {
    expect(renditionsFor(1080).map((r) => r.name)).toEqual(["360p", "720p", "1080p"]);
    expect(renditionsFor(720).map((r) => r.name)).toEqual(["360p", "720p"]);
    // Screen recordings of large displays keep their sharpness.
    expect(renditionsFor(2160).map((r) => r.name)).toEqual(["360p", "720p", "1080p", "1440p", "2160p"]);
    expect(renditionsFor(1600).map((r) => r.name)).toEqual(["360p", "720p", "1080p", "1440p"]);
    expect(renditionsFor(241)).toEqual([expect.objectContaining({ name: "241p", height: 240 })]);
  });
});

describe("lastTimestamp", () => {
  it("reads the first CSV field, whatever ffprobe appends", () => {
    // Exact shape of a Chromium MediaRecorder recording's packet listing.
    expect(lastTimestamp("0.000000,\n0.034000,\n6.351000,\n6.392000,\n")).toBeCloseTo(6.392);
    expect(lastTimestamp("0.000000\n0.067000\n3.933000\n")).toBeCloseTo(3.933);
    expect(lastTimestamp("N/A,\n\n")).toBe(0);
  });
});

describe("timeSpan", () => {
  it("measures packets from the first to the last, also for files that start later than 0", () => {
    expect(timeSpan("0.000000\n1.000000\n29.966667\n")).toBeCloseTo(29.967);
    expect(timeSpan("12.500000\n13.000000\n42.466667\n")).toBeCloseTo(29.967);
    expect(timeSpan("N/A,\n\n")).toBe(0);
  });
});

describe("textSearchConfig", () => {
  it("maps language codes to stemming configurations", () => {
    expect(textSearchConfig("en")).toBe("english");
    expect(textSearchConfig("de-AT")).toBe("german");
    expect(textSearchConfig("ja")).toBe("simple");
  });
});

describe("media tokens", () => {
  const secret = fixedPurposeKey("media", "s".repeat(40));
  it("round-trips and rejects tampering, other secrets and expiry", () => {
    const token = signMediaToken(secret, "asset-1", "tenant-1");
    expect(verifyMediaToken(secret, token)).toMatchObject({ a: "asset-1", t: "tenant-1" });
    expect(verifyMediaToken(fixedPurposeKey("media", "x".repeat(40)), token)).toBeNull();
    const [payload, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ a: "asset-2", t: "tenant-1", e: 9e9 })).toString("base64url");
    expect(verifyMediaToken(secret, `${forged}.${sig}`)).toBeNull();
    expect(verifyMediaToken(secret, `${payload}`)).toBeNull();
    expect(verifyMediaToken(secret, signMediaToken(secret, "a", "t", -1))).toBeNull();
  });

  it("gives the same file the same address for a while, so players are not restarted", () => {
    expect(signMediaToken(secret, "asset-1", "tenant-1")).toBe(signMediaToken(secret, "asset-1", "tenant-1"));
    expect(signMediaToken(secret, "asset-1", "tenant-1")).not.toBe(signMediaToken(secret, "asset-2", "tenant-1"));
  });
});

describe("LocalDiskStore", () => {
  it("rejects keys that escape the root", async () => {
    const store = new LocalDiskStore(await mkdtemp(join(tmpdir(), "store-")));
    for (const key of ["../x", "a/../../x", "/etc/passwd", "a//b", ""]) {
      await expect(store.put(key, "x")).rejects.toThrow(/invalid object key/);
    }
  });

  it("enforces size limits without leaving partial files", async () => {
    const store = new LocalDiskStore(await mkdtemp(join(tmpdir(), "store-")));
    await expect(
      store.put("a/big", Readable.from([Buffer.alloc(10), Buffer.alloc(10)]), { maxBytes: 15 }),
    ).rejects.toBeInstanceOf(TooLargeError);
    expect(await store.size("a/big")).toBeNull();
    expect(await store.put("a/ok", "hello", { maxBytes: 5 })).toEqual({ bytes: 5 });
    expect(await readFile(await store.localPath("a/ok"), "utf8")).toBe("hello");
  });
});
