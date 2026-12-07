import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { aiVendorOffers, readsAloud, speechOnly } from "@academy/contracts";
import { listVoices, speak, transcriptionClient } from "../src/ai/audio.js";
import { chatVendor } from "../src/ai/connections.js";
import {
  dialoguePieces,
  elevenDialogue,
  elevenModels,
  elevenPieceLength,
  scribeSegments,
} from "../src/ai/elevenlabs.js";

/** What the fake ElevenLabs was asked. */
const seen: { method: string; path: string; key?: string; body?: Record<string, unknown>; form?: string }[] = [];
/** When set, speech recognition without logs is refused (an account without zero retention). */
let refuseNoLogs = false;

/** ElevenLabs' API as far as the portal uses it. */
function fakeElevenLabs(): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const path = req.url ?? "";
      const raw = Buffer.concat(chunks);
      const key = req.headers["xi-api-key"] as string | undefined;
      const json = (v: unknown, status = 200) => (
        res.writeHead(status, { "content-type": "application/json" }),
        res.end(JSON.stringify(v))
      );
      if (key !== "eleven-key") return json({ detail: { status: "invalid_api_key" } }, 401);
      const isJson = (req.headers["content-type"] ?? "").includes("application/json");
      seen.push({
        method: req.method ?? "",
        path,
        key,
        ...(isJson ? { body: JSON.parse(raw.toString("utf8")) } : { form: raw.toString("latin1") }),
      });
      if (path.startsWith("/v1/text-to-speech/") || path.startsWith("/v1/text-to-dialogue")) {
        res.writeHead(200, { "content-type": "audio/mpeg" });
        return res.end(Buffer.from(`ID3-${seen.length}`));
      }
      if (path.startsWith("/v1/speech-to-text")) {
        if (refuseNoLogs && path.includes("enable_logging=false"))
          return json({ detail: { message: "Zero retention mode is only available to enterprise customers" } }, 403);
        return json({
          language_code: "deu",
          text: "Hallo Welt. Wie geht es?",
          audio_duration_secs: 3.5,
          words: [
            { text: "Hallo", type: "word", start: 0.1, end: 0.5 },
            { text: " ", type: "spacing", start: 0.5, end: 0.6 },
            { text: "Welt.", type: "word", start: 0.6, end: 1.2 },
            { text: " ", type: "spacing", start: 1.2, end: 1.3 },
            { text: "(laughs)", type: "audio_event", start: 1.3, end: 1.5 },
            { text: "Wie", type: "word", start: 1.5, end: 1.8 },
            { text: " ", type: "spacing", start: 1.8, end: 1.9 },
            { text: "geht", type: "word", start: 1.9, end: 2.2 },
            { text: " ", type: "spacing", start: 2.2, end: 2.3 },
            { text: "es?", type: "word", start: 2.3, end: 3.4 },
          ],
        });
      }
      if (path.startsWith("/v2/voices")) {
        if (!path.includes("next_page_token=p2")) {
          return json({
            voices: [
              {
                voice_id: "v-anna",
                name: "Anna",
                category: "premade",
                labels: { language: "de" },
                verified_languages: [{ language: "de" }, { language: "en" }],
              },
              { voice_id: "v-me", name: "My clone", category: "cloned", labels: {} },
            ],
            has_more: true,
            next_page_token: "p2",
          });
        }
        return json({
          voices: [{ voice_id: "v-kai", name: "Kai", category: "generated", verified_languages: [{ language: "et" }] }],
          has_more: false,
        });
      }
      if (path.startsWith("/v1/models")) {
        return json([
          { model_id: "eleven_v3", name: "Eleven v3", can_do_text_to_speech: true },
          { model_id: "eleven_multilingual_v2", name: "Multilingual v2", can_do_text_to_speech: true },
          { model_id: "eleven_english_sts_v2", name: "Speech to speech", can_do_text_to_speech: false },
        ]);
      }
      json({ detail: "not found" }, 404);
    });
  });
}

let server: Server;
let endpoint: string;
let dir: string;

beforeAll(async () => {
  server = fakeElevenLabs();
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  dir = await mkdtemp(join(tmpdir(), "eleven-"));
});

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await rm(dir, { recursive: true, force: true });
});

beforeEach(() => {
  seen.length = 0;
  refuseNoLogs = false;
});

describe("ElevenLabs as a speech provider (ADR 0436)", () => {
  it("is a vendor of speech recognition and speech output only", () => {
    expect(speechOnly("elevenlabs")).toBe(true);
    expect(speechOnly("mistral")).toBe(false);
    expect(aiVendorOffers("elevenlabs", "speech")).toBe(true);
    expect(aiVendorOffers("elevenlabs", "transcription")).toBe(true);
    expect(aiVendorOffers("elevenlabs", "chat")).toBe(false);
    expect(aiVendorOffers("elevenlabs", "embeddings")).toBe(false);
    expect(aiVendorOffers("elevenlabs", "pronunciation")).toBe(false);
    expect(readsAloud("elevenlabs", "et")).toBe(true);
    expect(() => chatVendor("elevenlabs")).toThrow(/ElevenLabs offers no language models/);
  });

  it("reads a text with the voice, the model and the language, with its key", async () => {
    const spoken = await speak(
      { vendor: "elevenlabs", endpoint, apiKey: "eleven-key", model: "eleven_v3", voice: "v-anna" },
      "Guten Tag.",
      "de-DE",
    );
    expect(spoken.contentType).toBe("audio/mpeg");
    expect(spoken.audio.length).toBeGreaterThan(0);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.path).toBe("/v1/text-to-speech/v-anna?output_format=mp3_44100_64");
    expect(seen[0]!.body).toEqual({ text: "Guten Tag.", model_id: "eleven_v3", language_code: "de" });
  });

  it("leaves the language to Multilingual v2, which finds it itself", async () => {
    await speak(
      { vendor: "elevenlabs", endpoint, apiKey: "eleven-key", model: "eleven_multilingual_v2", voice: "v-anna" },
      "Bonjour.",
      "fr",
    );
    expect(seen[0]!.body).toEqual({ text: "Bonjour.", model_id: "eleven_multilingual_v2" });
  });

  it("reads a long text in pieces cut at sentence ends, each knowing its neighbours", async () => {
    const sentence = "Das ist ein Satz über das Lernen im Zug. ";
    const text = sentence.repeat(Math.ceil((elevenPieceLength("eleven_v3") * 2.5) / sentence.length));
    const spoken = await speak(
      { vendor: "elevenlabs", endpoint, apiKey: "eleven-key", model: "eleven_v3", voice: "v-anna" },
      text,
      "de",
    );
    expect(seen.length).toBe(3);
    for (const s of seen) {
      const piece = s.body!.text as string;
      expect(piece.length).toBeLessThanOrEqual(elevenPieceLength("eleven_v3"));
      expect(piece.endsWith(".")).toBe(true);
    }
    expect(seen[0]!.body!.previous_text).toBeUndefined();
    expect(seen[1]!.body!.previous_text).toBeTruthy();
    expect(seen[1]!.body!.next_text).toBeTruthy();
    expect(seen[2]!.body!.next_text).toBeUndefined();
    expect(spoken.audio.toString()).toBe("ID3-1ID3-2ID3-3");
  });

  it("refuses to read without a voice: ElevenLabs has no default one", async () => {
    await expect(
      speak({ vendor: "elevenlabs", endpoint, apiKey: "eleven-key", model: "eleven_v3", voice: null }, "Hallo."),
    ).rejects.toThrow(/needs a voice/);
    expect(seen).toHaveLength(0);
  });

  it("reports a wrong key as the provider's answer", async () => {
    await expect(
      speak({ vendor: "elevenlabs", endpoint, apiKey: "wrong", model: "eleven_v3", voice: "v-anna" }, "Hallo."),
    ).rejects.toMatchObject({ status: 401 });
  });

  it("reads a conversation of two voices in requests of at most 1,800 characters", async () => {
    const lines = Array.from({ length: 12 }, (_, i) => ({
      voice: i % 2 ? "v-kai" : "v-anna",
      text: `Zeile ${i}: ${"Wissen ".repeat(40)}`.trim(),
    }));
    const pieces = dialoguePieces(lines);
    expect(pieces.length).toBeGreaterThan(1);
    for (const p of pieces) expect(p.reduce((n, l) => n + l.text.length, 0)).toBeLessThanOrEqual(1800);
    expect(pieces.flat().map((l) => l.voice)).toEqual(lines.map((l) => l.voice));

    const spoken = await elevenDialogue(
      { endpoint, apiKey: "eleven-key", model: "eleven_multilingual_v2" },
      lines,
      "de",
    );
    expect(seen).toHaveLength(pieces.length);
    expect(seen[0]!.path).toBe("/v1/text-to-dialogue?output_format=mp3_44100_64");
    // A conversation needs v3 or newer: an older model is replaced by v3.
    expect(seen[0]!.body!.model_id).toBe("eleven_v3");
    expect(seen[0]!.body!.language_code).toBe("de");
    expect((seen[0]!.body!.inputs as { voice_id: string }[])[0]!.voice_id).toBe("v-anna");
    expect(spoken.characters).toBe(lines.reduce((n, l) => n + l.text.length, 0));
  });

  it("takes at most ten voices in a conversation", async () => {
    const lines = Array.from({ length: 11 }, (_, i) => ({ voice: `v-${i}`, text: "Hallo." }));
    await expect(elevenDialogue({ endpoint, apiKey: "eleven-key", model: "eleven_v3" }, lines)).rejects.toThrow(
      /at most ten voices/,
    );
  });

  it("hears speech with Scribe as segments per sentence, the seconds and the language", async () => {
    const file = join(dir, "hallo.wav");
    await writeFile(file, Buffer.alloc(64));
    const heard = await transcriptionClient({
      vendor: "elevenlabs",
      endpoint,
      apiKey: "eleven-key",
      model: "scribe_v3",
    }).transcribeTimed(file, "de-DE");
    expect(heard.seconds).toBe(3.5);
    expect(heard.language).toBe("de");
    expect(heard.segments).toEqual([
      { startMs: 100, endMs: 1200, text: "Hallo Welt." },
      { startMs: 1500, endMs: 3400, text: "Wie geht es?" },
    ]);
    expect(seen[0]!.path).toBe("/v1/speech-to-text?enable_logging=false");
    expect(seen[0]!.form).toContain("scribe_v3");
    expect(seen[0]!.form).toContain('name="language_code"');
  });

  it("asks again with logs when the account has no zero retention", async () => {
    refuseNoLogs = true;
    const file = join(dir, "hallo2.wav");
    await writeFile(file, Buffer.alloc(64));
    const heard = await transcriptionClient({
      vendor: "elevenlabs",
      endpoint,
      apiKey: "eleven-key",
      model: "scribe_v3",
    }).transcribeTimed(file, "de");
    expect(heard.segments).toHaveLength(2);
    expect(seen.map((s) => s.path)).toEqual(["/v1/speech-to-text?enable_logging=false", "/v1/speech-to-text"]);
  });

  it("reports a failed recognition the way the routing reads it", async () => {
    const file = join(dir, "hallo3.wav");
    await writeFile(file, Buffer.alloc(64));
    await expect(
      transcriptionClient({ vendor: "elevenlabs", endpoint, apiKey: "wrong", model: "scribe_v3" }).transcribeTimed(
        file,
        "de",
      ),
    ).rejects.toThrow(/^transcription failed: 401/);
  });

  it("cuts Scribe's words after 12 seconds without a sentence end", () => {
    const words = Array.from({ length: 30 }, (_, i) => ({ text: `w${i} `, type: "word", start: i, end: i + 0.9 }));
    const segments = scribeSegments(words);
    expect(segments.length).toBeGreaterThan(1);
    expect(segments.every((s) => s.endMs - s.startMs <= 13_000)).toBe(true);
  });

  it("lists the account's voices page by page, with languages, and marks voices made from a person", async () => {
    const list = await listVoices({ vendor: "elevenlabs", endpoint, apiKey: "eleven-key" });
    expect(list.listed).toBe(true);
    expect(list.voices).toEqual([
      { id: "v-anna", label: "Anna", languages: ["de", "en"] },
      { id: "v-kai", label: "Kai", languages: ["et"] },
      { id: "v-me", label: "My clone", own: true },
    ]);
    expect(seen.map((s) => s.path)).toEqual([
      "/v2/voices?page_size=100",
      "/v2/voices?page_size=100&next_page_token=p2",
    ]);
  });

  it("lists the models that read aloud, and Scribe's for recognition", async () => {
    expect(await elevenModels({ endpoint, apiKey: "eleven-key" }, "speech")).toEqual([
      { id: "eleven_v3", label: "Eleven v3" },
      { id: "eleven_multilingual_v2", label: "Multilingual v2" },
    ]);
    expect((await elevenModels({ endpoint, apiKey: "eleven-key" }, "transcription")).map((m) => m.id)).toEqual([
      "scribe_v3",
      "scribe_v2",
    ]);
  });
});
