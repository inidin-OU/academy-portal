import { describe, expect, it } from "vitest";
import { joinDictation } from "../components/dictation";
import { downsample, levelOf, SPEECH_RATE, wav } from "./audio-capture";

describe("microphone audio for speech recognition", () => {
  it("writes 16 kHz mono 16-bit WAV", async () => {
    const blob = wav(new Float32Array([0, 0.5, -0.5, 2]));
    expect(blob.type).toBe("audio/wav");
    const v = new DataView(await blob.arrayBuffer());
    expect(v.byteLength).toBe(44 + 8);
    expect(v.getUint32(24, true)).toBe(SPEECH_RATE);
    expect(v.getUint16(22, true)).toBe(1);
    expect(v.getInt16(46, true)).toBe(Math.trunc(0.5 * 0x7fff));
    // Louder than full scale is clipped.
    expect(v.getInt16(50, true)).toBe(0x7fff);
  });

  it("downsamples by averaging, across the blocks", () => {
    const out = downsample([new Float32Array([1, 1, 1]), new Float32Array([0, 0, 0])], 48_000);
    expect([...out]).toEqual([1, 0]);
    expect(downsample([new Float32Array([0.1, 0.2])], SPEECH_RATE)).toHaveLength(2);
  });

  it("measures loudness, and puts dictated text after what is in the field", () => {
    expect(levelOf(new Float32Array([0.5, -0.5]))).toBeCloseTo(0.5);
    expect(levelOf(new Float32Array())).toBe(0);
    expect(joinDictation("", "Hallo")).toBe("Hallo");
    expect(joinDictation("Erkläre mir  ", "Kubernetes")).toBe("Erkläre mir Kubernetes");
  });
});
