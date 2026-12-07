import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runFfmpeg } from "../src/media/self-test.js";

/**
 * The Content Credentials self-test runs ffmpeg for its sample files and for the cut of its signed
 * video; every run is stopped after a time limit, so a stuck run can't hold the self-test.
 */
describe("ffmpeg in the self-test", () => {
  it("stops a run that takes longer than its limit", async () => {
    const out = join(mkdtempSync(join(tmpdir(), "cc-ffmpeg-")), "long.wav");
    // -re reads the source in real time: 30 s of sound take 30 s, far over the limit of 1 s.
    const started = Date.now();
    const error = await runFfmpeg(["-re", "-f", "lavfi", "-i", "sine=frequency=440:duration=30"], out, 1).then(
      () => null,
      (e: Error) => e.message,
    );
    expect(Date.now() - started).toBeLessThan(20_000);
    expect(error).toMatch(/took longer than 1 s|isn't here/);
  });
});
