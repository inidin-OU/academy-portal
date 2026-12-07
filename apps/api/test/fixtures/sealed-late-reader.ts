// An upload past maxBytes into the sealed store, in bare Node: no test runner and none of its handlers for
// uncaught errors (storage-sealed.test.ts runs it). The store behind starts reading only once the sealed
// stream has failed and closed, so its error is always emitted before anyone reads it: without a listener
// of its own on that stream (src/storage/sealed.ts, sealing()) the error goes past the caller and Node ends
// the process with status 1. Status 0 and "refused: TooLargeError" when the store refuses as it should.
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { SealedStore, type FileKeyring } from "../../src/storage/sealed.js";
import { LocalDiskStore, TooLargeError } from "../../src/storage/store.js";

const ID = "11111111-0000-4000-8000-000000000001";
const key = randomBytes(32);
const keys: FileKeyring = { current: async () => ({ id: ID, key }), byId: async () => key };

class LateDisk extends LocalDiskStore {
  override async put(...args: Parameters<LocalDiskStore["put"]>) {
    const body = args[1];
    // A 'close' listener, not events.once(): that one listens for 'error' too and would hide the fault.
    if (body instanceof Readable && !body.closed) {
      await new Promise<void>((done, fail) => {
        const stuck = setTimeout(() => fail(new Error("the sealed stream never closed")), 10_000);
        body.on("close", () => {
          clearTimeout(stuck);
          done();
        });
      });
    }
    return super.put(...args);
  }
}

const root = await mkdtemp(join(tmpdir(), "academy-sealed-late-"));
try {
  const store = new SealedStore(new LateDisk(root), keys);
  const outcome = await store.put("a/big", randomBytes(100_000), { maxBytes: 70_000 }).then(
    () => "stored",
    (err: unknown) => (err instanceof TooLargeError ? "refused: TooLargeError" : `failed: ${String(err)}`),
  );
  const left = await stat(join(root, "a/big")).then(
    () => true,
    () => false,
  );
  console.log(outcome + (left ? " (a file was left behind)" : ""));
  process.exitCode = outcome === "refused: TooLargeError" && !left ? 0 : 2;
} finally {
  await rm(root, { recursive: true, force: true });
}
