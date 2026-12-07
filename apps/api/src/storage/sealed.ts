/** Files sealed at rest (ADR 0448): an encrypting store in front of another, segment by segment. */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, mkdtemp, open, readdir, rename, rm, stat } from "node:fs/promises";
import { basename, join, relative, sep } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { open as openSealed, seal } from "../crypto/kms.js";
import { type ByteRange, type LocalDiskStore, type ObjectStore, TooLargeError, isObjectKey } from "./store.js";
import { holdErrors } from "./streams.js";

/**
 * Stored files encrypted at rest (ADR 0448). Every object gets a data key of its own, wrapped by the
 * organisation's key where the object belongs to one (its key names the organisation: the keyring's
 * key, the platform's or the organisation's own key service), else by the platform's file key. The data
 * key is bound to the object's key, so a file can't be passed off as another. The content is sealed in
 * segments of 64 KiB with AES-256-GCM: a range (a video player seeking, a download resumed) reads and
 * opens only its segments, and a segment cut off, swapped or moved fails its tag. The last segment
 * carries a flag of its own, so a file cut short at a segment's end fails too.
 *
 * The header has a fixed size, so a data key is wrapped anew (rotation, an organisation's own key
 * service) by writing the header in place, without touching the content:
 *
 *   0  "AEF1"              4  version (1)          5  wrapping: 0 the file key, 1 the organisation's key
 *   6  the key's id (16)   22 the organisation (16, zeros with the file key)
 *   38 the nonces' prefix (7)   45 the segment size (uint32)   49 the wrapped data key (60)   109 segments
 *
 * Each segment is ciphertext and tag. Its nonce is the prefix, its number (uint32) and the last flag;
 * its additional data the magic, the version, the prefix and the segment size (what never changes).
 * Files written before (no header) are read as they are until the sweep (maintain) seals them.
 */

/** The first bytes of every sealed file. */
export const SEALED_MAGIC = Buffer.from("AEF1");
const VERSION = 1;
const SEGMENT = 64 * 1024;
const TAG = 16;
const HEAD = 109;
const WRAPPED = 60;
const ZERO_ID = Buffer.alloc(16);

/** The platform's file keys: the one new files take, and every one older files may name. */
export interface FileKeyring {
  /** Throws KeyUnavailableError while the key service can't give it. */
  current(): Promise<{ id: string; key: Buffer }>;
  byId(id: string): Promise<Buffer>;
}

/** The organisations' keys (the keyring, ADR 0007), for the objects that belong to one. */
export interface OrganisationKeyring {
  /** The organisation an object key names (a segment that is an organisation's id), or null. */
  tenantOf(objectKey: string): Promise<string | null>;
  /** Its key for new objects; null while it has none yet (the object then takes the platform's file key). */
  current(tenantId: string): Promise<{ id: string; key: Buffer } | null>;
  /** Throws KeyDestroyedError for a destroyed key (crypto-shredded), KeyUnavailableError while its service can't give it. */
  byId(tenantId: string, keyId: string): Promise<Buffer>;
}

type Wrapping = { kind: 0; keyId: string; tenantId: null } | { kind: 1; keyId: string; tenantId: string };

interface Opened {
  wrapping: Wrapping;
  /** The additional data of every segment. */
  aad: Buffer;
  dataKey: Buffer;
  prefix: Buffer;
  segment: number;
  /** The ciphertext's length after the header, and the plaintext's. */
  body: number;
  size: number;
}

const dekLabel = (key: string) => `file:${key}`;
const idBytes = (id: string) => Buffer.from(id.replace(/-/g, ""), "hex");
const idText = (b: Buffer) => {
  const h = b.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function nonce(prefix: Buffer, index: number, last: boolean): Buffer {
  const n = Buffer.alloc(12);
  prefix.copy(n, 0, 0, 7);
  n.writeUInt32BE(index, 7);
  n[11] = last ? 1 : 0;
  return n;
}

function aadOf(prefix: Buffer, segment: number): Buffer {
  const s = Buffer.alloc(4);
  s.writeUInt32BE(segment);
  return Buffer.concat([SEALED_MAGIC, Buffer.from([VERSION]), prefix, s]);
}

/** The file's key, nonce prefix and additional data every segment of one file is sealed with. */
interface SegmentKey {
  dataKey: Buffer;
  prefix: Buffer;
  aad: Buffer;
}

function sealSegment(k: SegmentKey, index: number, last: boolean, plain: Buffer): Buffer {
  const cipher = createCipheriv("aes-256-gcm", k.dataKey, nonce(k.prefix, index, last));
  cipher.setAAD(k.aad);
  return Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
}

function openSegment(o: Opened, index: number, last: boolean, sealedPart: Buffer): Buffer {
  const decipher = createDecipheriv("aes-256-gcm", o.dataKey, nonce(o.prefix, index, last), { authTagLength: 16 });
  decipher.setAAD(o.aad);
  decipher.setAuthTag(sealedPart.subarray(sealedPart.length - TAG));
  return Buffer.concat([decipher.update(sealedPart.subarray(0, sealedPart.length - TAG)), decipher.final()]);
}

/** The header's part that names the wrapping (bytes 5 to 38) and the wrapped key (49 to 109). */
function wrappingBytes(w: Wrapping): Buffer {
  return Buffer.concat([Buffer.from([w.kind]), idBytes(w.keyId), w.tenantId ? idBytes(w.tenantId) : ZERO_ID]);
}

/** How many segments a body of this many bytes has (at least one: an empty file is one empty segment). */
const segmentsOf = (body: number, segment: number) => Math.max(1, Math.ceil(body / (segment + TAG)));

/** The plaintext stream as the sealed one: the header first, then the segments, the last one flagged. */
class SealStream extends Transform {
  private parts: Buffer[] = [];
  private held = 0;
  private index = 0;
  private started = false;

  constructor(
    private readonly dataKey: Buffer,
    private readonly prefix: Buffer,
    private readonly head: Buffer,
  ) {
    super();
  }

  private get aad() {
    return aadOf(this.prefix, SEGMENT);
  }

  /** What each segment is sealed with; the additional data is made afresh for each one. */
  private get segmentKey(): SegmentKey {
    return { dataKey: this.dataKey, prefix: this.prefix, aad: this.aad };
  }

  private start() {
    if (!this.started) {
      this.started = true;
      this.push(this.head);
    }
  }

  override _transform(chunk: Buffer, _enc: BufferEncoding, cb: (err?: Error | null) => void) {
    this.start();
    this.parts.push(chunk);
    this.held += chunk.length;
    // A full segment goes out only once more follows, so the last one is known when the stream ends.
    while (this.held > SEGMENT) {
      const all = Buffer.concat(this.parts);
      this.push(sealSegment(this.segmentKey, this.index++, false, all.subarray(0, SEGMENT)));
      this.parts = [all.subarray(SEGMENT)];
      this.held = all.length - SEGMENT;
    }
    cb();
  }

  override _flush(cb: (err?: Error | null) => void) {
    this.start();
    this.push(sealSegment(this.segmentKey, this.index, true, Buffer.concat(this.parts)));
    cb();
  }
}

/** Counts the plaintext and refuses it past maxBytes, as LocalDiskStore does (consuming the rest). */
class Limit extends Transform {
  bytes = 0;
  private exceeded = false;
  constructor(private readonly maxBytes?: number) {
    super();
  }
  override _transform(chunk: Buffer, _enc: BufferEncoding, cb: (err?: Error | null, data?: Buffer) => void) {
    this.bytes += chunk.length;
    if (this.maxBytes !== undefined && this.bytes > this.maxBytes) this.exceeded = true;
    cb(null, this.exceeded ? undefined : chunk);
  }
  override _flush(cb: (err?: Error | null) => void) {
    cb(this.exceeded ? new TooLargeError(this.maxBytes!) : null);
  }
}

/** The store that seals what it writes and opens what it reads, in front of the real one. */
export class SealedStore implements ObjectStore {
  /** Where a sealed file is opened for a tool that needs a file for a moment: beside the store, never in /tmp. */
  private readonly plainDir: string;

  constructor(
    readonly disk: LocalDiskStore,
    private readonly keys: FileKeyring,
    /** The organisations' keys; without them every object takes the platform's file key. */
    private readonly organisations: OrganisationKeyring | null = null,
  ) {
    this.plainDir = join(disk.root, ".plain");
  }

  /** The wrapping a new object takes: its organisation's current key, else the platform's file key. */
  private async wrappingFor(key: string): Promise<{ wrapping: Wrapping; wrapKey: Buffer }> {
    const tenantId = this.organisations ? await this.organisations.tenantOf(key) : null;
    const own = tenantId && this.organisations ? await this.organisations.current(tenantId) : null;
    if (tenantId && own) return { wrapping: { kind: 1, keyId: own.id, tenantId }, wrapKey: own.key };
    const { id, key: wrapKey } = await this.keys.current();
    return { wrapping: { kind: 0, keyId: id, tenantId: null }, wrapKey };
  }

  private async unwrapKey(w: Wrapping): Promise<Buffer> {
    if (w.kind === 0) return this.keys.byId(w.keyId);
    if (!this.organisations) throw new Error("a file sealed with an organisation's key, and no keyring here");
    return this.organisations.byId(w.tenantId, w.keyId);
  }

  /** A new header for <key>: a fresh data key, wrapped as wrappingFor says. */
  private async newHeader(key: string): Promise<{ head: Buffer; dataKey: Buffer; prefix: Buffer }> {
    const { wrapping, wrapKey } = await this.wrappingFor(key);
    const dataKey = randomBytes(32);
    const prefix = randomBytes(7);
    const segment = Buffer.alloc(4);
    segment.writeUInt32BE(SEGMENT);
    const head = Buffer.concat([
      SEALED_MAGIC,
      Buffer.from([VERSION]),
      wrappingBytes(wrapping),
      prefix,
      segment,
      seal(wrapKey, dataKey, dekLabel(key)),
    ]);
    if (head.length !== HEAD) throw new Error("a sealed file's header came out at the wrong size");
    return { head, dataKey, prefix };
  }

  /** The stream of <key>'s plaintext, sealed. */
  private async sealing(key: string, body: Readable): Promise<Readable> {
    const { head, dataKey, prefix } = await this.newHeader(key);
    const sealed = new SealStream(dataKey, prefix, head);
    // pipe() passes no errors on: a failing source ends the sealed stream, and so the write.
    body.on("error", (err) => sealed.destroy(err));
    // The store behind reads the sealed stream only after an await of its own (its mkdir). A source
    // that fails before that (an upload past maxBytes) would throw its error with no listener, past
    // the caller, and take the process down. The store's pipeline still finds the stream errored and
    // rejects with that error.
    sealed.on("error", () => undefined);
    // The source may have failed while the header was made: end the sealed stream with its error.
    if (body.destroyed) sealed.destroy(body.errored ?? new Error("the source closed before it was sealed"));
    return body.pipe(sealed);
  }

  async put(key: string, body: Readable | Buffer | string, opts: { maxBytes?: number } = {}) {
    const source = typeof body === "string" || Buffer.isBuffer(body) ? Readable.from([Buffer.from(body)]) : body;
    const limit = new Limit(opts.maxBytes);
    // An error of the source or the limit ends the sealed stream too, and the inner store removes its part file.
    // The source's listener comes before the await for the key: a client that aborts meanwhile must not
    // take the process down (ADR 0519). pipe() waits for that await, so nothing is read before it.
    source.on("error", (err) => limit.destroy(err));
    holdErrors(limit);
    const sealed = await this.sealing(key, limit);
    source.pipe(limit);
    await this.disk.put(key, sealed);
    return { bytes: limit.bytes };
  }

  /** The header of the file at <path>, or null for a file written before (plain). No key needed. */
  private async header(
    path: string,
  ): Promise<{ wrapping: Wrapping; prefix: Buffer; segment: number; wrapped: Buffer; size: number } | null> {
    const fh = await open(path, "r");
    try {
      const { size } = await fh.stat();
      const h = Buffer.alloc(HEAD);
      const { bytesRead } = await fh.read(h, 0, HEAD, 0);
      if (bytesRead < HEAD || !h.subarray(0, 4).equals(SEALED_MAGIC) || h[4] !== VERSION || (h[5] !== 0 && h[5] !== 1))
        return null;
      const segment = h.readUInt32BE(45);
      if (segment !== SEGMENT) return null;
      const keyId = idText(h.subarray(6, 22));
      const wrapping: Wrapping =
        h[5] === 1 ? { kind: 1, keyId, tenantId: idText(h.subarray(22, 38)) } : { kind: 0, keyId, tenantId: null };
      return {
        wrapping,
        prefix: Buffer.from(h.subarray(38, 45)),
        segment,
        wrapped: Buffer.from(h.subarray(49, HEAD)),
        size,
      };
    } finally {
      await fh.close();
    }
  }

  /** The header of a sealed file at <path>, with its data key opened; null for a plain one. */
  private async opened(key: string, path: string): Promise<Opened | null> {
    const h = await this.header(path);
    if (!h) return null;
    const dataKey = openSealed(await this.unwrapKey(h.wrapping), h.wrapped, dekLabel(key));
    const body = h.size - HEAD;
    return {
      wrapping: h.wrapping,
      aad: aadOf(h.prefix, h.segment),
      dataKey,
      prefix: h.prefix,
      segment: h.segment,
      body,
      size: body - segmentsOf(body, h.segment) * TAG,
    };
  }

  private async pathOf(key: string): Promise<string | null> {
    const path = await this.disk.localPath(key);
    try {
      return (await stat(path)).isFile() ? path : null;
    } catch {
      return null;
    }
  }

  async get(key: string, range?: ByteRange): Promise<Readable | null> {
    const path = await this.pathOf(key);
    if (!path) return null;
    const o = await this.opened(key, path);
    if (!o) return this.disk.get(key, range);
    const start = range?.start ?? 0;
    const end = Math.min(range?.end ?? o.size - 1, o.size - 1);
    return Readable.from(this.segments(path, o, start, end));
  }

  /** The plaintext from <start> to <end> (inclusive), segment by segment. */
  private async *segments(path: string, o: Opened, start: number, end: number): AsyncGenerator<Buffer> {
    if (o.size === 0 || start > end) {
      // Still open the one segment: an empty file whose tag doesn't hold is refused like any other.
      if (o.size === 0) await this.readSegment(path, o, 0);
      return;
    }
    const count = segmentsOf(o.body, o.segment);
    for (let i = Math.floor(start / o.segment); i <= Math.floor(end / o.segment) && i < count; i++) {
      const plain = await this.readSegment(path, o, i);
      const from = i * o.segment;
      yield plain.subarray(Math.max(0, start - from), Math.min(plain.length, end - from + 1));
    }
  }

  private async readSegment(path: string, o: Opened, index: number): Promise<Buffer> {
    const count = segmentsOf(o.body, o.segment);
    const offset = index * (o.segment + TAG);
    const length = Math.min(o.segment + TAG, o.body - offset);
    if (length < TAG) throw new Error("a sealed file ends inside a segment");
    const part = Buffer.alloc(length);
    const fh = await open(path, "r");
    try {
      await fh.read(part, 0, length, HEAD + offset);
    } finally {
      await fh.close();
    }
    return openSegment(o, index, index === count - 1, part);
  }

  async size(key: string): Promise<number | null> {
    const path = await this.pathOf(key);
    if (!path) return null;
    const h = await this.header(path);
    if (!h) return (await stat(path)).size;
    const body = h.size - HEAD;
    return body - segmentsOf(body, h.segment) * TAG;
  }

  async putDirectory(prefix: string, dir: string): Promise<number> {
    let count = 0;
    const walk = async (d: string): Promise<void> => {
      for (const entry of await readdir(d, { withFileTypes: true })) {
        const full = join(d, entry.name);
        if (entry.isDirectory()) await walk(full);
        else {
          await this.put(`${prefix}/${relative(dir, full).split(sep).join("/")}`, createReadStream(full));
          count++;
        }
      }
    };
    await walk(dir);
    return count;
  }

  deletePrefix(prefix: string): Promise<void> {
    return this.disk.deletePrefix(prefix);
  }

  async localCopy(key: string, dir: string): Promise<string> {
    const path = await this.disk.localPath(key);
    if (!(await this.pathOf(key)) || !(await this.header(path))) return path;
    await mkdir(dir, { recursive: true });
    const out = join(dir, `${basename(key)}-${randomBytes(6).toString("hex")}`);
    await pipeline((await this.get(key))!, createWriteStream(out, { mode: 0o600 }));
    return out;
  }

  async withLocalFile<T>(key: string, use: (path: string) => Promise<T>): Promise<T> {
    const path = await this.pathOf(key);
    if (!path || !(await this.header(path))) return use(await this.disk.localPath(key));
    await mkdir(this.plainDir, { recursive: true, mode: 0o700 });
    const dir = await mkdtemp(join(this.plainDir, "f-"));
    try {
      return await use(await this.localCopy(key, dir));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  /**
   * Wraps <key>'s data key anew where it isn't wrapped as a new object would be: a retired key (a
   * rotation), the platform's file key for an organisation's object, the organisation's key service
   * changed. Only the header changes, in place, in one write. False when nothing was to do.
   */
  async rewrap(key: string, path?: string): Promise<boolean> {
    const at = path ?? (await this.disk.localPath(key));
    const h = await this.header(at);
    if (!h) return false;
    const want = await this.wrappingFor(key);
    if (
      want.wrapping.kind === h.wrapping.kind &&
      want.wrapping.keyId === h.wrapping.keyId &&
      want.wrapping.tenantId === h.wrapping.tenantId
    )
      return false;
    const dataKey = openSealed(await this.unwrapKey(h.wrapping), h.wrapped, dekLabel(key));
    const wrapped = seal(want.wrapKey, dataKey, dekLabel(key));
    if (wrapped.length !== WRAPPED) throw new Error("a wrapped data key came out at the wrong size");
    // Bytes 5 to 109: the wrapping, the prefix and segment size as they were, the new wrapped key.
    const segment = Buffer.alloc(4);
    segment.writeUInt32BE(h.segment);
    const part = Buffer.concat([wrappingBytes(want.wrapping), h.prefix, segment, wrapped]);
    const fh = await open(at, "r+");
    try {
      await fh.write(part, 0, part.length, 5);
      await fh.sync();
    } finally {
      await fh.close();
    }
    return true;
  }

  /**
   * The storage sweep (ADR 0448): files written before encryption are sealed in place, one at a time
   * (sealed into a part file beside, which takes its name only when the file didn't change meanwhile);
   * sealed files whose data key isn't wrapped as a new one would be are wrapped anew (rewrap). Opened
   * copies a hard stop left behind (.plain) go first. A file whose key is destroyed (an erased
   * organisation) or can't be had now is left, and counted.
   */
  async maintain(opts: { limit?: number } = {}): Promise<{ sealed: number; rewrapped: number; left: number }> {
    await rm(this.plainDir, { recursive: true, force: true });
    let sealed = 0;
    let rewrapped = 0;
    let left = 0;
    const root = this.disk.root;
    const walk = async (d: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(d, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const full = join(d, entry.name);
        if (entry.isDirectory()) {
          if (full !== this.plainDir) await walk(full);
          continue;
        }
        if (!entry.isFile() || /\.part-\d+-\d+$/.test(entry.name)) continue;
        const key = relative(root, full).split(sep).join("/");
        if (!isObjectKey(key) || (opts.limit !== undefined && sealed + rewrapped >= opts.limit)) {
          left++;
          continue;
        }
        try {
          if (await this.header(full)) {
            if (await this.rewrap(key, full)) rewrapped++;
            continue;
          }
          if (await this.sealInPlace(key, full)) sealed++;
          else left++;
        } catch {
          left++;
        }
      }
    };
    await walk(root);
    return { sealed, rewrapped, left };
  }

  private async sealInPlace(key: string, full: string): Promise<boolean> {
    const before = await stat(full);
    const tmp = `${full}.part-${process.pid}-${Date.now()}`;
    try {
      await pipeline(
        await this.sealing(key, createReadStream(full)),
        createWriteStream(tmp, { mode: before.mode & 0o777 }),
      );
      const now = await stat(full);
      if (now.ino !== before.ino || now.mtimeMs !== before.mtimeMs || now.size !== before.size) {
        await rm(tmp, { force: true });
        return false;
      }
      await rename(tmp, full);
      return true;
    } catch (err) {
      await rm(tmp, { force: true });
      throw err;
    }
  }
}

/** Whether a string is an id as organisations have them (the segment tenantOf looks for). */
export const looksLikeId = (s: string) => UUID.test(s);
