import { describe, expect, it } from "vitest";
import { isAudio, isVideo, transcriptMarkdown } from "../src/knowledge/recordings.js";
import { wav } from "./file-fixtures.js";

describe("recordings in knowledge sources (ADR 0399)", () => {
  it("are taken by their bytes, not their name", () => {
    expect(isAudio(wav(1), "wav")).toBe(true);
    expect(isAudio(Buffer.from("ID3\u0004\u0000"), "mp3")).toBe(true);
    expect(isAudio(Buffer.from([0xff, 0xfb, 0x90, 0x00]), "mp3")).toBe(true);
    expect(isAudio(Buffer.from("OggS\u0000\u0002"), "opus")).toBe(true);
    expect(isAudio(Buffer.from("fLaC\u0000"), "flac")).toBe(true);
    expect(isAudio(Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from("ftypM4A ")]), "m4a")).toBe(true);
    expect(isAudio(Buffer.from("plain words"), "wav")).toBe(false);
    expect(isAudio(wav(1), "mp3")).toBe(false);
  });

  it("become sections of a few minutes, each headed by the time it starts at", () => {
    const md = transcriptMarkdown("Onboarding call", [
      { startMs: 0, endMs: 4000, text: "Welcome to the team." },
      { startMs: 4000, endMs: 9000, text: " Here is how expenses work. " },
      { startMs: 200_000, endMs: 205_000, text: "Now the travel rules." },
      { startMs: 3_700_000, endMs: 3_705_000, text: "Questions?" },
      { startMs: 3_706_000, endMs: 3_707_000, text: "  " },
    ]);
    expect(md).toBe(
      "# Onboarding call\n\n## 00:00\n\nWelcome to the team. Here is how expenses work.\n\n## 03:20\n\nNow the travel rules.\n\n## 1:01:40\n\nQuestions?",
    );
    expect(transcriptMarkdown("Silence", [{ startMs: 0, endMs: 1000, text: " " }])).toBe("");
  });

  it("take films by their bytes, and put what a film shows where it is seen", () => {
    expect(isVideo(Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from("ftypisom")]), "mp4")).toBe(true);
    expect(isVideo(Buffer.concat([Buffer.from([0, 0, 0, 0x08]), Buffer.from("wide")]), "mov")).toBe(true);
    expect(isVideo(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01]), "webm")).toBe(true);
    expect(isVideo(Buffer.from("plain words here"), "mp4")).toBe(false);
    const md = transcriptMarkdown(
      "Demo",
      [
        { startMs: 0, endMs: 3000, text: "This is the order screen." },
        { startMs: 40_000, endMs: 43_000, text: "Click approve." },
      ],
      [{ atMs: 30_000, text: "> Seen (screenshot): The order list." }],
    );
    expect(md).toBe(
      "# Demo\n\n## 00:00\n\nThis is the order screen.\n\n> Seen (screenshot): The order list.\n\nClick approve.",
    );
  });
});
