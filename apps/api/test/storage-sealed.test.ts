import { randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, readFile, readdir, rm, stat, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PassThrough, Readable } from "node:stream";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  FileKeys,
  OrganisationFileKeys,
  okmsWrapper,
  platformWrapper,
  type KeyWrapper,
} from "../src/crypto/file-keys.js";
import { KeyDestroyedError, KeyUnavailableError } from "../src/crypto/kms.js";
import { OkmsCipher, OkmsError } from "../src/crypto/okms.js";
import { SEALED_MAGIC, SealedStore, type FileKeyring, type OrganisationKeyring } from "../src/storage/sealed.js";
import { LocalDiskStore, TooLargeError } from "../src/storage/store.js";
import { holdErrors, pipeOn } from "../src/storage/streams.js";
import { createTestApp, signup, type TestContext } from "./helpers.js";
import { withTenant } from "../src/db/client.js";

/**
 * Stored files encrypted at rest (ADR 0448): the sealed store on a temporary folder, the file keys
 * in the test database, the KMS's encrypt and decrypt against a stand-in on 127.0.0.1.
 */

const readAll = async (r: Readable | null) => {
  if (!r) return null;
  const parts: Buffer[] = [];
  for await (const c of r) parts.push(c as Buffer);
  return Buffer.concat(parts);
};

/** Organisations' keys as the keyring gives them: one id per organisation, rotatable, destroyable. */
class OrgKeys implements OrganisationKeyring {
  tenants = new Set<string>();
  keys = new Map<string, Map<string, Buffer | null>>();
  active = new Map<string, string>();
  add(tenantId: string) {
    this.tenants.add(tenantId);
    return this.rotate(tenantId);
  }
  rotate(tenantId: string) {
    const id = randomUUID();
    (this.keys.get(tenantId) ?? this.keys.set(tenantId, new Map()).get(tenantId)!).set(id, randomBytes(32));
    this.active.set(tenantId, id);
    return id;
  }
  destroy(tenantId: string) {
    for (const id of this.keys.get(tenantId)?.keys() ?? []) this.keys.get(tenantId)!.set(id, null);
  }
  async tenantOf(objectKey: string) {
    return objectKey.split("/").find((s) => this.tenants.has(s)) ?? null;
  }
  async current(tenantId: string) {
    const id = this.active.get(tenantId)!;
    return { id, key: await this.byId(tenantId, id) };
  }
  async byId(tenantId: string, keyId: string) {
    const k = this.keys.get(tenantId)?.get(keyId);
    if (k === null) throw new KeyDestroyedError("destroyed");
    if (!k) throw new KeyUnavailableError("no such key");
    return k;
  }
}

class OneKey implements FileKeyring {
  keys = new Map([["11111111-0000-4000-8000-000000000001", randomBytes(32)]]);
  active = "11111111-0000-4000-8000-000000000001";
  async current() {
    return { id: this.active, key: this.keys.get(this.active)! };
  }
  async byId(id: string) {
    const k = this.keys.get(id);
    if (!k) throw new KeyUnavailableError("no such file key");
    return k;
  }
}

let root: string;
let disk: LocalDiskStore;
let keys: OneKey;
let store: SealedStore;
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});
async function fresh() {
  root = await mkdtemp(join(tmpdir(), "academy-sealed-"));
  disk = new LocalDiskStore(root);
  keys = new OneKey();
  store = new SealedStore(disk, keys);
}

describe("sealed store (ADR 0448)", () => {
  it("gives back what it took, at every size around the segments, and keeps no plaintext on disk", async () => {
    await fresh();
    for (const n of [0, 1, 65535, 65536, 65537, 3 * 65536, 200_001]) {
      const data = randomBytes(n);
      const { bytes } = await store.put(
        `videos/t/a/${n}`,
        Readable.from([data.subarray(0, Math.floor(n / 3)), data.subarray(Math.floor(n / 3))]),
      );
      expect(bytes).toBe(n);
      expect(await store.size(`videos/t/a/${n}`)).toBe(n);
      expect((await readAll(await store.get(`videos/t/a/${n}`)))!.equals(data)).toBe(true);
      const onDisk = await readFile(join(root, `videos/t/a/${n}`));
      expect(onDisk.subarray(0, 4).equals(SEALED_MAGIC)).toBe(true);
      if (n >= 64) expect(onDisk.includes(data.subarray(0, 64))).toBe(false);
    }
    const text = "Kundendaten: ein Satz, der auf der Platte nicht lesbar sein darf.";
    await store.put("files/t/note.txt", text);
    expect((await readFile(join(root, "files/t/note.txt"))).toString("latin1")).not.toContain("Kundendaten");
  });

  it("reads a range from its segments only, across their borders", async () => {
    await fresh();
    const data = randomBytes(5 * 65536 + 123);
    await store.put("videos/t/a/v.mp4", data);
    for (const [start, end] of [
      [0, 0],
      [65535, 65536],
      [65536, 2 * 65536 + 7],
      [5 * 65536, 5 * 65536 + 122],
      [100, 100_000],
      [0, data.length - 1],
    ] as const) {
      const got = await readAll(await store.get("videos/t/a/v.mp4", { start, end }));
      expect(got!.equals(data.subarray(start, end + 1))).toBe(true);
    }
  });

  it("refuses a file changed on disk, cut short at a segment's end, or put under another key", async () => {
    await fresh();
    const data = randomBytes(3 * 65536);
    await store.put("a/one", data);
    const path = join(root, "a/one");
    const sealed = await readFile(path);
    // One bit changed in the middle.
    const flipped = Buffer.from(sealed);
    flipped[flipped.length >> 1] = flipped[flipped.length >> 1]! ^ 1;
    await writeFile(path, flipped);
    await expect(readAll(await store.get("a/one"))).rejects.toThrow();
    // The last segment gone: the one before it isn't flagged as the last.
    await writeFile(path, sealed);
    await truncate(path, sealed.length - (65536 + 16));
    await expect(readAll(await store.get("a/one"))).rejects.toThrow();
    // The same file under another key: its data key is bound to the first one.
    await writeFile(join(root, "a/two"), sealed);
    await expect(store.get("a/two")).rejects.toThrow();
  });

  it("refuses without its file key, and writes nothing then", async () => {
    await fresh();
    await store.put("a/one", "x");
    keys.keys.clear();
    await expect(store.get("a/one")).rejects.toBeInstanceOf(KeyUnavailableError);
    await expect(store.put("a/two", "y")).rejects.toBeInstanceOf(Error);
    expect(await readdir(join(root, "a"))).toEqual(["one"]);
  });

  it("stops past maxBytes and leaves nothing behind", async () => {
    await fresh();
    await expect(store.put("a/big", randomBytes(100_000), { maxBytes: 70_000 })).rejects.toBeInstanceOf(TooLargeError);
    await expect(stat(join(root, "a/big"))).rejects.toThrow();
    expect((await readdir(join(root, "a")).catch(() => [])).filter((f) => f.includes(".part-"))).toEqual([]);
  });

  it("refuses past maxBytes also when the store behind starts reading late, and throws nothing past the caller", () => {
    // The disk store reads the sealed stream only after an await of its own (its mkdir). In bare Node,
    // with a store that reads only once the stream has failed and closed: a missing listener ends that
    // process every time. Inside the test runner its own handlers, and a 50 ms wait, did not show it.
    const run = spawnSync(process.execPath, ["--import", "tsx", "test/fixtures/sealed-late-reader.ts"], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      encoding: "utf8",
    });
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout.trim()).toBe("refused: TooLargeError");
  });

  it("fails the write, not the process, when the source fails before anything reads it (ADR 0519)", async () => {
    await fresh();
    // A client that aborts its upload while the stores still await (the file key, the folder): the
    // error comes before any pipe, with nobody else listening.
    const aborted = () => {
      const source = new PassThrough();
      process.nextTick(() => source.destroy(new Error("client aborted")));
      return source;
    };
    await expect(disk.put("a/aborted", aborted())).rejects.toThrow("client aborted");
    await expect(store.put("a/aborted", aborted())).rejects.toThrow("client aborted");
    await expect(stat(join(root, "a/aborted"))).rejects.toThrow();
  });

  it("passes a source's error on to what it is piped into (ADR 0519)", async () => {
    const from = new PassThrough();
    const to = pipeOn(from, new PassThrough());
    const failed = new Promise((resolve) => to.on("error", resolve));
    from.destroy(new Error("network gone"));
    expect(await failed).toMatchObject({ message: "network gone" });
    // A stream held for later keeps its error for whoever takes it.
    const held = holdErrors(new PassThrough());
    held.destroy(new Error("early"));
    await new Promise((done) => setImmediate(done));
    expect(held.errored).toMatchObject({ message: "early" });
  });

  it("reads files from before as they are, then seals them in place", async () => {
    await fresh();
    await disk.put("old/video.mp4", "plain before encryption");
    await disk.put("old/doc.pdf", randomBytes(70_000));
    const pdf = await readFile(join(root, "old/doc.pdf"));
    expect((await readAll(await store.get("old/video.mp4")))!.toString()).toBe("plain before encryption");
    expect((await readAll(await store.get("old/video.mp4", { start: 6, end: 11 })))!.toString()).toBe("before");
    expect(await store.maintain()).toEqual({ sealed: 2, rewrapped: 0, left: 0 });
    expect((await readFile(join(root, "old/video.mp4"))).subarray(0, 4).equals(SEALED_MAGIC)).toBe(true);
    expect((await readAll(await store.get("old/video.mp4")))!.toString()).toBe("plain before encryption");
    expect((await readAll(await store.get("old/doc.pdf")))!.equals(pdf)).toBe(true);
    expect(await store.maintain()).toEqual({ sealed: 0, rewrapped: 0, left: 0 });
  });

  it("seals an organisation's object with its key, wraps it anew after a rotation, and loses it with the key", async () => {
    root = await mkdtemp(join(tmpdir(), "academy-sealed-"));
    disk = new LocalDiskStore(root);
    keys = new OneKey();
    const orgs = new OrgKeys();
    const tenant = randomUUID();
    const first = orgs.add(tenant);
    store = new SealedStore(disk, keys, orgs);
    const data = randomBytes(150_000);
    await store.put(`videos/${tenant}/a/source`, data);
    await store.put("accounts/someone/note", "a free learner's note");
    const head = await readFile(join(root, `videos/${tenant}/a/source`));
    expect(head[5]).toBe(1);
    expect(head.subarray(22, 38).toString("hex")).toBe(tenant.replace(/-/g, ""));
    expect(head.subarray(6, 22).toString("hex")).toBe(first.replace(/-/g, ""));
    expect((await readFile(join(root, "accounts/someone/note")))[5]).toBe(0);
    // Rotated: old files read on, and the sweep wraps them anew, the header only.
    const second = orgs.rotate(tenant);
    expect((await readAll(await store.get(`videos/${tenant}/a/source`)))!.equals(data)).toBe(true);
    const before = await readFile(join(root, `videos/${tenant}/a/source`));
    expect(await store.maintain()).toEqual({ sealed: 0, rewrapped: 1, left: 0 });
    const after = await readFile(join(root, `videos/${tenant}/a/source`));
    expect(after.subarray(6, 22).toString("hex")).toBe(second.replace(/-/g, ""));
    expect(after.subarray(109).equals(before.subarray(109))).toBe(true);
    expect(
      (await readAll(await store.get(`videos/${tenant}/a/source`, { start: 70_000, end: 70_009 })))!.equals(
        data.subarray(70_000, 70_010),
      ),
    ).toBe(true);
    // The organisation's keys gone (erased, or destroyed on purpose): its files can't be read in any copy.
    orgs.destroy(tenant);
    await expect(store.get(`videos/${tenant}/a/source`)).rejects.toBeInstanceOf(KeyDestroyedError);
    expect(await store.maintain()).toEqual({ sealed: 0, rewrapped: 0, left: 1 });
    expect((await readAll(await store.get("accounts/someone/note")))!.toString()).toBe("a free learner's note");
  });

  it("wraps the platform's objects anew when the file key changes", async () => {
    await fresh();
    await store.put("accounts/x/doc", "under the first file key");
    keys.keys.set("22222222-0000-4000-8000-000000000002", randomBytes(32));
    keys.active = "22222222-0000-4000-8000-000000000002";
    expect(await store.maintain()).toEqual({ sealed: 0, rewrapped: 1, left: 0 });
    keys.keys.delete("11111111-0000-4000-8000-000000000001");
    expect((await readAll(await store.get("accounts/x/doc")))!.toString()).toBe("under the first file key");
  });

  it("opens a sealed file for a tool in the caller's folder, or for a moment beside the store", async () => {
    await fresh();
    await store.put("a/clip.mp4", "the clip");
    const work = await mkdtemp(join(tmpdir(), "academy-work-"));
    try {
      const copy = await store.localCopy("a/clip.mp4", work);
      expect(copy.startsWith(work)).toBe(true);
      expect(await readFile(copy, "utf8")).toBe("the clip");
    } finally {
      await rm(work, { recursive: true, force: true });
    }
    let seen = "";
    const result = await store.withLocalFile("a/clip.mp4", async (path) => {
      seen = path;
      return readFile(path, "utf8");
    });
    expect(result).toBe("the clip");
    await expect(stat(seen)).rejects.toThrow();
    expect(await readdir(join(root, ".plain"))).toEqual([]);
  });
});

/** A stand-in for OVHcloud's KMS: encrypt and decrypt with a key of its own, or a refusal. */
function fakeKms() {
  const own = randomBytes(32);
  const state = { refuse: false, calls: [] as string[], auth: "" };
  const server: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      state.calls.push(req.url ?? "");
      state.auth = String(req.headers.authorization ?? "");
      if (state.refuse) {
        res.writeHead(403, { "content-type": "application/json" });
        return res.end(JSON.stringify({ errors: ["access denied"] }));
      }
      const q = JSON.parse(body) as { plaintext?: string; ciphertext?: string; context: string };
      if (req.url?.endsWith("/encrypt")) {
        // Not a real JWE: the context and the plaintext under the stand-in's key, enough to round-trip.
        const x = Buffer.from(q.plaintext!, "base64").map((b, i) => b ^ own[i % 32]!);
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ ciphertext: `${q.context}.${Buffer.from(x).toString("base64url")}` }));
      }
      const [context, x] = q.ciphertext!.split(".");
      if (context !== q.context) {
        res.writeHead(400, { "content-type": "application/json" });
        return res.end(JSON.stringify({ errors: ["context mismatch"] }));
      }
      const p = Buffer.from(x!, "base64url").map((b, i) => b ^ own[i % 32]!);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ plaintext: Buffer.from(p).toString("base64") }));
    });
  });
  return { server, state };
}

describe("OVHcloud KMS as the file key's wrapper (ADR 0448)", () => {
  const kms = fakeKms();
  let endpoint = "";
  let tokenDir = "";
  beforeAll(async () => {
    await new Promise<void>((r) => kms.server.listen(0, "127.0.0.1", r));
    endpoint = `http://127.0.0.1:${(kms.server.address() as AddressInfo).port}`;
    tokenDir = await mkdtemp(join(tmpdir(), "academy-okms-"));
    await writeFile(join(tokenDir, "token"), "the-token\n");
  });
  afterAll(async () => {
    kms.server.close();
    await rm(tokenDir, { recursive: true, force: true });
  });
  const connection = () => ({
    endpoint,
    okmsId: "11111111-1111-4111-8111-111111111111",
    keyId: "22222222-2222-4222-8222-222222222222",
    tokenFile: join(tokenDir, "token"),
  });

  it("encrypts and decrypts through the service key, bound to the context, with the token", async () => {
    const cipher = new OkmsCipher(connection());
    const secret = randomBytes(32);
    const sealed = await cipher.encrypt(secret, "academy-file-key");
    expect((await cipher.decrypt(sealed, "academy-file-key")).equals(secret)).toBe(true);
    expect(kms.state.calls.at(-1)).toBe(
      "/api/11111111-1111-4111-8111-111111111111/v1/servicekey/22222222-2222-4222-8222-222222222222/decrypt",
    );
    expect(kms.state.auth).toBe("Bearer the-token");
    await expect(cipher.decrypt(sealed, "another")).rejects.toMatchObject({ kind: "refused" });
  });

  it("tells a refusal from a KMS that can't be reached", async () => {
    kms.state.refuse = true;
    await expect(new OkmsCipher(connection()).encrypt(randomBytes(32), "c")).rejects.toMatchObject({ kind: "refused" });
    kms.state.refuse = false;
    const gone = new OkmsCipher({ ...connection(), endpoint: "http://127.0.0.1:1" });
    const err = await gone.encrypt(randomBytes(32), "c").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(OkmsError);
    expect((err as OkmsError).kind).toBe("unreachable");
  });

  describe("file keys in the database", () => {
    let ctx: TestContext;
    beforeAll(async () => {
      ctx = await createTestApp();
    });
    afterAll(async () => {
      await ctx.close();
    });

    it("makes the file key once, wraps it anew for the KMS, and closes it when the KMS refuses", async () => {
      const sql = ctx.services.sql;
      await sql`delete from file_keys`;
      const platform = platformWrapper(randomBytes(32));
      const first = new FileKeys({ sql, preferred: platform, wrappers: [platform] });
      const a = await first.current();
      // A second process takes the same key.
      expect((await new FileKeys({ sql, preferred: platform, wrappers: [platform] }).current()).key.equals(a.key)).toBe(
        true,
      );
      const [row] = await sql<{ source: string; wrapped: Buffer }[]>`select source, wrapped from file_keys`;
      expect(row!.source).toBe("platform");
      expect(row!.wrapped.includes(a.key)).toBe(false);

      // The KMS key exists now: the next start wraps the file key there; the files stay as they are.
      const okms: KeyWrapper = okmsWrapper(connection());
      const now = { t: Date.now() };
      const switched = new FileKeys({ sql, preferred: okms, wrappers: [okms, platform], now: () => now.t });
      expect((await switched.byId(a.id)).equals(a.key)).toBe(true);
      const [after] = await sql<{ source: string; ref: string }[]>`select source, ref from file_keys`;
      expect(after).toMatchObject({ source: "okms", ref: "22222222-2222-4222-8222-222222222222" });
      // The platform's key alone opens it no more.
      await expect(new FileKeys({ sql, preferred: platform, wrappers: [platform] }).current()).rejects.toBeInstanceOf(
        KeyUnavailableError,
      );

      // The access taken away in the KMS: closed at the next refresh, also for files already open.
      kms.state.refuse = true;
      await switched.refresh();
      await expect(switched.current()).rejects.toBeInstanceOf(KeyUnavailableError);
      kms.state.refuse = false;
      now.t += 31_000;
      expect((await switched.current()).key.equals(a.key)).toBe(true);
      await sql`delete from file_keys`;
    });

    it("takes an organisation's key from the keyring for its objects, and none after the keys are destroyed", async () => {
      const owner = await signup(ctx.app);
      const tenant = owner.user.tenantId;
      const orgs = new OrganisationFileKeys({ sql: ctx.services.sql, keyring: ctx.services.keyring });
      expect(await orgs.tenantOf(`videos/${tenant}/a/source`)).toBe(tenant);
      expect(await orgs.tenantOf(`accounts/${randomUUID()}/x`)).toBeNull();
      expect(await orgs.tenantOf("covers/plain/name")).toBeNull();
      await withTenant(ctx.services.sql, { tenantId: tenant }, (tx) => ctx.services.keyring.fileKey(tx, tenant));
      const k = (await orgs.current(tenant))!;
      expect(k.key.length).toBe(32);
      expect((await orgs.byId(tenant, k.id)).equals(k.key)).toBe(true);
      await withTenant(ctx.services.sql, { tenantId: tenant }, (tx) => ctx.services.keyring.destroyAll(tx, tenant));
      orgs.invalidate();
      await expect(orgs.byId(tenant, k.id)).rejects.toBeInstanceOf(KeyDestroyedError);
    });

    it("never waits for a request that makes the organisation's first key: the platform's key until then, the organisation's after the sweep", async () => {
      const owner = await signup(ctx.app);
      const tenant = owner.user.tenantId;
      const sql = ctx.services.sql;
      // No active key: the next sealed field makes one, under the keyring's lock.
      await withTenant(sql, { tenantId: tenant }, (tx) => ctx.services.keyring.destroyAll(tx, tenant));
      const dir = await mkdtemp(join(tmpdir(), "academy-first-key-"));
      try {
        const platform = platformWrapper(randomBytes(32));
        const store = new SealedStore(
          new LocalDiskStore(dir),
          new FileKeys({ sql, preferred: platform, wrappers: [platform] }),
          new OrganisationFileKeys({ sql, keyring: ctx.services.keyring }),
        );
        const key = `evidence/${tenant}/proof`;
        const body = randomBytes(5000);
        // As the evidence upload: a field sealed first (the organisation's first key, under its lock), then the file, in one transaction.
        await withTenant(sql, { tenantId: tenant }, async (tx) => {
          await ctx.services.keyring.encrypt(tx, tenant, "test.field", "x");
          await store.put(key, Readable.from([body]));
        });
        expect((await readFile(join(dir, key)))[5]).toBe(0);
        expect((await readAll(await store.get(key)))!.equals(body)).toBe(true);
        expect((await store.maintain()).rewrapped).toBe(1);
        expect((await readFile(join(dir, key)))[5]).toBe(1);
        expect((await readAll(await store.get(key)))!.equals(body)).toBe(true);
      } finally {
        await rm(dir, { recursive: true, force: true });
        await sql`delete from file_keys`;
      }
    });

    it("seals a dump with the file key and opens it again; leaves it where nothing is sealed (dump-seal-cli)", async () => {
      const dir = await mkdtemp(join(tmpdir(), "academy-dumps-"));
      try {
        const plain = join(dir, "x.plain");
        const dump = randomBytes(90_000);
        await writeFile(plain, dump);
        const cli = (args: string[], env: Record<string, string> = {}, input?: Buffer) =>
          spawnSync(process.execPath, ["--import", "tsx", "src/storage/dump-seal-cli.ts", ...args], {
            cwd: fileURLToPath(new URL("..", import.meta.url)),
            encoding: "utf8",
            env: { ...process.env, DATABASE_URL: ctx.config.databaseUrl, FILES_ENCRYPTION: "on", ...env },
            input,
          });
        const sealed = cli(["seal", dir, "20261123T100000Z-abc.dump", plain]);
        expect(sealed.status, sealed.stderr).toBe(0);
        expect(existsSync(plain)).toBe(false);
        const onDisk = await readFile(join(dir, "20261123T100000Z-abc.dump"));
        expect(onDisk.subarray(0, 4).equals(SEALED_MAGIC)).toBe(true);
        expect(onDisk.includes(dump.subarray(0, 64))).toBe(false);
        const opened = cli(["open", dir, "20261123T100000Z-abc.dump", join(dir, "back")]);
        expect(opened.status, opened.stderr).toBe(0);
        expect((await readFile(join(dir, "back"))).equals(dump)).toBe(true);
        // From stdin (deploy/update/deploy.sh pipes pg_dump in): nothing unsealed on the disk, and it opens the same.
        const piped = cli(["seal", dir, "piped.dump", "-"], {}, dump);
        expect(piped.status, piped.stderr).toBe(0);
        expect((await readFile(join(dir, "piped.dump"))).subarray(0, 4).equals(SEALED_MAGIC)).toBe(true);
        expect(cli(["open", dir, "piped.dump", join(dir, "piped")]).status).toBe(0);
        expect((await readFile(join(dir, "piped"))).equals(dump)).toBe(true);
        await writeFile(plain, dump);
        expect(cli(["seal", dir, "other.dump", plain], { FILES_ENCRYPTION: "off" }).status).toBe(3);
        expect(existsSync(plain)).toBe(true);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
  });
});
