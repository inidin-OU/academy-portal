import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

it("installs the signed attendance webhook once and preserves custom LiveKit configuration", () => {
  const dir = mkdtempSync(join(tmpdir(), "academy-attendance-"));
  try {
    const conf = join(dir, "livekit.yaml"),
      env = join(dir, "api.env");
    writeFileSync(conf, "port: 7880\nkeys:\n  example: example-secret\n");
    writeFileSync(env, "LIVEKIT_API_KEY=example\nLIVEKIT_API_SECRET=example-secret\n");
    const run = () =>
      spawnSync(
        process.execPath,
        [resolve("../../deploy/configure-livekit-webhook.mjs"), conf, env, "http://127.0.0.1:4000"],
        { encoding: "utf8" },
      );
    const first = run();
    expect(first.status, first.stderr).toBe(10);
    expect(first.stdout).not.toContain("example");
    const configured = readFileSync(conf, "utf8");
    expect(configured).toContain('api_key: "example"');
    expect(configured).toContain("http://127.0.0.1:4000/v1/livekit/webhook");
    expect(run().status).toBe(0);
    expect(readFileSync(conf, "utf8")).toBe(configured);
    writeFileSync(conf, "port: 7880\nwebhook:\n  urls: [https://custom.example/events]\n");
    expect(run().status).toBe(0);
    expect(readFileSync(conf, "utf8")).toContain("custom.example");
    expect(readFileSync(conf, "utf8")).not.toContain("/v1/livekit/webhook");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
