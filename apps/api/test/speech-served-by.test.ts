import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { markedSpeech, RoutedSpeech } from "../src/ai/audio.js";
import type { ChainLink } from "../src/ai/connections.js";
import { speakDialog } from "../src/audio/course-audio.js";
import { Breaker } from "../src/ai/routed.js";
import {
  ContentCredentialsUnavailable,
  recordContentCredentials,
  resetContentCredentials,
  type ContentCredentialsLine,
} from "../src/media/provenance.js";

/**
 * Speech from a chain of providers says which one read it (ADR 0295): the file's Content
 * Credentials and the stored file's key name that provider, not the first in the chain.
 */
describe("who read it", () => {
  const server = createServer((req, res) => {
    if (req.url?.startsWith("/down/")) return void res.writeHead(503).end("down");
    if (req.url?.endsWith("/audio/speech"))
      return void res.writeHead(200, { "content-type": "audio/mpeg" }).end(Buffer.from("ID3 spoken"));
    res.writeHead(404).end();
  });
  let base = "";
  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise((r) => server.close(r)));

  const link = (id: string, path: string, model: string, voice: string): ChainLink => ({
    modelId: `m-${id}`,
    connectionId: `c-${id}`,
    vendor: "compatible",
    apiKey: "k",
    endpoint: `${base}/${path}/v1`,
    model,
    inputPrice: null,
    outputPrice: null,
    cacheReadPrice: null,
    cacheWritePrice: null,
    voice,
    effort: null,
    overBudget: false,
  });

  it.each(["compatible", "elevenlabs"] as const)("refuses an empty dialog before using %s", async (vendor) => {
    const head = { ...link("1", "up", "tts", "anna"), vendor };
    const speech = new RoutedSpeech([head], new Breaker(), "speech.lesson");
    await expect(
      speakDialog(speech, head, { lines: [], voiceA: "anna", voiceB: "ben", language: "de" }, () => {}),
    ).rejects.toThrow("a spoken dialog needs at least one line");
  });

  it("names the provider that stepped in when the first one failed", async () => {
    const speech = new RoutedSpeech(
      [link("1", "down", "first-tts", "anna"), link("2", "up", "second-tts", "ben")],
      new Breaker(),
      "speech.lesson",
    );
    const spoken = await speech.speak("Guten Tag.");
    expect(spoken.audio.toString()).toBe("ID3 spoken");
    expect(spoken.by).toEqual({ connectionId: "c-2", vendor: "compatible", model: "second-tts", voice: "ben" });
  });

  it("names the first when all is well", async () => {
    const speech = new RoutedSpeech(
      [link("3", "up", "first-tts", "anna"), link("4", "up", "second-tts", "ben")],
      new Breaker(),
      "speech.lesson",
    );
    expect((await speech.speak("Guten Tag.")).by).toMatchObject({
      connectionId: "c-3",
      model: "first-tts",
      voice: "anna",
    });
  });

  it("marks what was read aloud as that provider's, and keeps a line of it (ADR 0317)", async () => {
    const lines: ContentCredentialsLine[] = [];
    resetContentCredentials();
    recordContentCredentials((line) => lines.push(line));
    const off = { cert: null, key: null, alg: "es256" as const, tsaUrl: null, socket: null, stored: null };
    try {
      const speech = new RoutedSpeech(
        [link("5", "down", "first-tts", "anna"), link("6", "up", "second-tts", "ben")],
        new Breaker(),
        "speech.assistant",
      );
      const spoken = await speech.speak("Guten Tag.");
      // Nothing to sign with here: the speech goes out as it came, and the line says so.
      expect((await markedSpeech({ contentCredentials: off }, spoken, "readAloud")).equals(spoken.audio)).toBe(true);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ kind: "readAloud", outcome: "none" });
      expect(lines[0]!.generator).toContain("second-tts (ben)");
      // In production, speech that can't be signed isn't given out (ADR 0303).
      await expect(
        markedSpeech({ contentCredentials: { ...off, mode: "production" } }, spoken, "narration"),
      ).rejects.toBeInstanceOf(ContentCredentialsUnavailable);
      expect(lines[1]).toMatchObject({ kind: "narration", outcome: "refused" });
    } finally {
      recordContentCredentials(null);
      resetContentCredentials();
    }
  });
});
