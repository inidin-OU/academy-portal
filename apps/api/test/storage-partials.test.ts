import { mkdtemp, readdir, rm, utimes, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { LocalDiskStore } from "../src/storage/store.js";

let root: string | undefined;
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

describe("local store sweep", () => {
  it("removes only stale half-written files a hard stop left behind", async () => {
    root = await mkdtemp(join(tmpdir(), "academy-store-"));
    const store = new LocalDiskStore(root);
    await store.put("creative/a/file", "kept");
    await mkdir(join(root, "creative/a"), { recursive: true });
    const stale = join(root, "creative/a/file.part-123-1700000000000"),
      fresh = join(root, "creative/a/other.part-456-1700000000001");
    await writeFile(stale, "half");
    await writeFile(fresh, "writing");
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await utimes(stale, old, old);
    await writeFile(join(root, "creative/a/name.part-x"), "not ours");
    expect(await store.sweepPartials()).toBe(1);
    expect((await readdir(join(root, "creative/a"))).sort()).toEqual([
      "file",
      "name.part-x",
      "other.part-456-1700000000001",
    ]);
    expect(await store.size("creative/a/file")).toBe(4);
  });
});
