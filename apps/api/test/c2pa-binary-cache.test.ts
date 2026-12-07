/** Runs the C2PA fetcher's normal CLI on inert release bytes to verify caching, bounds and publication. */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, expect, it } from "vitest";

const execute = promisify(execFile);
const temp: string[] = [];
const native = Buffer.from("example native fixture");
// A ZIP with just the text above in its deflated index.node entry.
const archive = Buffer.from(
  "UEsDBBQAAAAIAAAAIVBhh2hKGAAAABYAAAAKAAAAaW5kZXgubm9kZUutSMwtyElVyEssySxLVUjLrCgpLUoFAFBLAQIUABQAAAAIAAAAIVBhh2hKGAAAABYAAAAKAAAAAAAAAAAAAACAAQAAAABpbmRleC5ub2RlUEsFBgAAAAABAAEAOAAAAEAAAAAAAA==",
  "base64",
);
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const release = JSON.parse(readFileSync(new URL("../../../deploy/c2pa-binaries.json", import.meta.url), "utf8")) as {
  sha256: Record<string, string>;
};
const targets = Object.keys(release.sha256);
const expected = { archiveBytes: archive.length, nativeBytes: native.length, nativeSha256: hash(native) };

function installer(
  options: { offline?: boolean; bytes?: Buffer; file?: Partial<typeof expected>; archiveHash?: string } = {},
) {
  const root = mkdtempSync(join(tmpdir(), "c2pa-cache-test-"));
  temp.push(root);
  const script = join(root, "c2pa-binary.mjs");
  copyFileSync(new URL("../../../deploy/c2pa-binary.mjs", import.meta.url), script);
  const cache = join(root, "cache");
  const version = join(cache, "fixture");
  mkdirSync(version, { recursive: true });
  const url = options.offline
    ? "invalid:"
    : "data:application/zip;base64," + (options.bytes ?? archive).toString("base64");
  const pins = {
    version: "fixture",
    url,
    sha256: Object.fromEntries(targets.map((key) => [key, options.archiveHash ?? hash(archive)])),
    files: Object.fromEntries(targets.map((key) => [key, { ...expected, ...options.file }])),
  };
  writeFileSync(join(root, "c2pa-binaries.json"), JSON.stringify(pins));
  return { version, dest: join(version, "index.node"), run: () => execute(process.execPath, [script, cache]) };
}

afterEach(() => {
  for (const dir of temp.splice(0)) rmSync(dir, { recursive: true, force: true });
});

it("reuses verified installed bytes offline without an archive marker", async () => {
  const { dest, run } = installer({ offline: true });
  writeFileSync(dest, native);
  expect((await run()).stdout.trim()).toBe(dest);
});

it("refreshes stale same-length bytes left by a previous install and verifies the replacement", async () => {
  const { dest, run } = installer();
  writeFileSync(dest, Buffer.alloc(native.length));
  writeFileSync(dest + ".zip.sha256", hash(archive) + "\n");
  expect((await run()).stdout.trim()).toBe(dest);
  expect(readFileSync(dest)).toEqual(native);
});

it("allows concurrent installs to publish the same complete binary", async () => {
  const { version, dest, run } = installer();
  const completed = await Promise.all([run(), run()]);
  expect(completed.map((result) => result.stdout.trim())).toEqual([dest, dest]);
  expect(readdirSync(version)).toEqual(["index.node"]);
  expect(readFileSync(dest)).toEqual(native);
});

it.each([
  ["long response", { bytes: Buffer.concat([archive, Buffer.from("x")]) }, "exceeds its pinned length"],
  ["short response", { bytes: archive.subarray(0, -1) }, "shorter than its pinned length"],
  ["wrong archive digest", { archiveHash: hash(native) }, "is not the pinned"],
  ["wrong unpacked length", { file: { nativeBytes: native.length + 1 } }, "unexpected C2PA archive member"],
  ["wrong native digest", { file: { nativeSha256: hash(archive) } }, "pinned native SHA-256"],
] as const)("refuses %s before publishing a file", async (_label, options, message) => {
  const { dest, run } = installer(options);
  await expect(run()).rejects.toMatchObject({ stderr: expect.stringContaining(message) });
  expect(existsSync(dest)).toBe(false);
});
