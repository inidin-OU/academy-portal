import { describe, expect, it } from "vitest";
import { pcm16, resample, samplesOf } from "./relay-client";

describe("audio for the relay (ADR 0334)", () => {
  it("turns samples into PCM16 little-endian and back", () => {
    const back = samplesOf(pcm16(new Float32Array([0, 0.5, -0.5, 1, -1, 2])));
    expect([...back].map((s) => Math.round(s * 100) / 100)).toEqual([0, 0.5, -0.5, 1, -1, 1]);
    expect(new Uint8Array(pcm16(new Float32Array([0.5])))).toEqual(new Uint8Array([0xff, 0x3f]));
  });

  it("resamples the microphone's rate to the session's", () => {
    // 48 kHz down to 24 kHz (OpenAI) and 16 kHz (Mistral), 16 kHz up to 24 kHz.
    expect(resample(new Float32Array(480), 48_000, 24_000)).toHaveLength(240);
    expect(resample(new Float32Array(480), 48_000, 16_000)).toHaveLength(160);
    expect(resample(new Float32Array(160), 16_000, 24_000)).toHaveLength(240);
    expect([...resample(new Float32Array([0, 1, 0, 1]), 48_000, 24_000)]).toEqual([0.5, 0.5]);
    const same = new Float32Array([1, 2]);
    expect(resample(same, 24_000, 24_000)).toBe(same);
  });
});
