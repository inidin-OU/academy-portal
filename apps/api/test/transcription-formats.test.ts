import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WhisperHttpTranscription } from "../src/media/transcription.js";

/** What the server was asked for, by model. */
const asked: { model: string; format: string | null; timestamps: boolean }[] = [];
let server: Server;
let url = "";
let dir = "";
let file = "";

beforeAll(async () => {
  // Like OpenAI: whisper-1 answers verbose_json with segments; the gpt-4o models refuse it and answer json with text only.
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("latin1");
      const field = (name: string) =>
        new RegExp(`name="${name.replace(/[[\]]/g, "\\$&")}"\\r\\n\\r\\n([^\\r]*)`).exec(raw)?.[1] ?? null;
      const model = field("model") ?? "";
      const format = field("response_format");
      const timestamps = raw.includes('name="timestamp_granularities[]"');
      asked.push({ model, format, timestamps });
      const json = (v: unknown, status = 200) => (
        res.writeHead(status, { "content-type": "application/json" }),
        res.end(JSON.stringify(v))
      );
      if (model.startsWith("gpt-") && (format === "verbose_json" || timestamps)) {
        return json(
          { error: { message: `response_format 'verbose_json' is not compatible with model '${model}'` } },
          400,
        );
      }
      if (format === "verbose_json")
        return json({ duration: 2, language: "french", segments: [{ start: 0, end: 2, text: " Bonjour." }] });
      return json({ text: "Bonjour.", usage: { seconds: 2 } });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  dir = await mkdtemp(join(tmpdir(), "stt-"));
  file = join(dir, "turn.wav");
  await writeFile(file, Buffer.alloc(4000));
});
afterAll(async () => {
  server.close();
  await rm(dir, { recursive: true, force: true });
});

describe("speech recognition formats (ADR 0219 addendum)", () => {
  it("asks OpenAI's newer models for text only, and falls back when a format is refused", async () => {
    asked.length = 0;
    const newer = await new WhisperHttpTranscription({ url, model: "gpt-4o-mini-transcribe" }).transcribeTimed(
      file,
      "fr",
    );
    expect(newer.segments).toEqual([{ startMs: 0, endMs: 2000, text: "Bonjour." }]);
    expect(asked).toEqual([{ model: "gpt-4o-mini-transcribe", format: "json", timestamps: false }]);

    asked.length = 0;
    const older = await new WhisperHttpTranscription({ url, model: "whisper-1" }).transcribeTimed(file, "fr");
    expect(older).toMatchObject({ segments: [{ startMs: 0, endMs: 2000, text: "Bonjour." }], language: "fr" });
    expect(asked).toEqual([{ model: "whisper-1", format: "verbose_json", timestamps: true }]);

    // A model not known to refuse it, that does: asked once more without.
    asked.length = 0;
    const unknown = await new WhisperHttpTranscription({ url, model: "gpt-voice-recogniser" }).transcribeTimed(
      file,
      "fr",
    );
    expect(unknown.segments[0]!.text).toBe("Bonjour.");
    expect(asked.map((a) => a.format)).toEqual(["verbose_json", "json"]);
  });
});
