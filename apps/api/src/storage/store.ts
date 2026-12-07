import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { holdErrors } from "./streams.js";

/**
 * Blob storage for media. Keys are slash-separated paths such as
 * `videos/{tenantId}/{assetId}/hls/master.m3u8`. Development and tests use
 * the local disk; production plugs an S3-compatible implementation in behind
 * the same interface (HLD §14.1).
 */
export interface ObjectStore {
  /** Writes `body`, failing with `TooLargeError` (and leaving nothing behind) past `maxBytes`. */
  put(key: string, body: Readable | Buffer | string, opts?: { maxBytes?: number }): Promise<{ bytes: number }>;
  /** The content, or the bytes `range.start` to `range.end` (inclusive) of it. */
  get(key: string, range?: ByteRange): Promise<Readable | null>;
  size(key: string): Promise<number | null>;
  /** Uploads every file under a local directory to `prefix/…`. */
  putDirectory(prefix: string, dir: string): Promise<number>;
  deletePrefix(prefix: string): Promise<void>;
  /**
   * A local file with the object's content, for tools like ffmpeg that need a file, in `dir` (the
   * caller's work folder, which it removes) where the object has to be opened first (sealed, ADR 0448).
   */
  localCopy(key: string, dir: string): Promise<string>;
  /** The same for a moment: `use` gets the file, which is gone afterwards where it was opened for it. */
  withLocalFile<T>(key: string, use: (path: string) => Promise<T>): Promise<T>;
}

/** Bytes of an object, both ends included. */
export interface ByteRange {
  start: number;
  end: number;
}

export class TooLargeError extends Error {
  constructor(readonly maxBytes: number) {
    super(`upload exceeds ${maxBytes} bytes`);
  }
}

const KEY_RE = /^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/;
/** Whether a string is an object key the stores take. */
export const isObjectKey = (key: string) => KEY_RE.test(key) && !key.split("/").some((p) => p === ".." || p === "");

export class LocalDiskStore implements ObjectStore {
  readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  private path(key: string): string {
    if (!KEY_RE.test(key) || key.split("/").some((p) => p === ".." || p === "")) {
      throw new Error(`invalid object key: ${key}`);
    }
    const p = resolve(this.root, key);
    if (!p.startsWith(this.root + sep)) throw new Error(`invalid object key: ${key}`);
    return p;
  }

  async put(key: string, body: Readable | Buffer | string, opts: { maxBytes?: number } = {}) {
    const path = this.path(key);
    const source = holdErrors(
      typeof body === "string" || Buffer.isBuffer(body) ? Readable.from([Buffer.from(body)]) : body,
    );
    // The source's error, should it fail during the mkdir, waits for the pipeline below (ADR 0519).
    await mkdir(dirname(path), { recursive: true });
    const tmp = `${path}.part-${process.pid}-${Date.now()}`;
    let bytes = 0;
    let exceeded = false;
    // Past the limit, keep consuming but discard: failing mid-stream would destroy
    // the source (an HTTP request), leaving no way to answer the client.
    const limit = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        bytes += chunk.length;
        if (opts.maxBytes !== undefined && bytes > opts.maxBytes) exceeded = true;
        cb(null, exceeded ? undefined : chunk);
      },
      flush(cb) {
        cb(exceeded ? new TooLargeError(opts.maxBytes!) : null);
      },
    });
    try {
      await pipeline(source, limit, createWriteStream(tmp));
      await rename(tmp, path);
    } catch (err) {
      await rm(tmp, { force: true });
      throw err;
    }
    return { bytes };
  }

  async get(key: string, range?: ByteRange): Promise<Readable | null> {
    const path = this.path(key);
    try {
      if (!(await stat(path)).isFile()) return null;
    } catch {
      return null;
    }
    return range ? createReadStream(path, { start: range.start, end: range.end }) : createReadStream(path);
  }

  async size(key: string): Promise<number | null> {
    try {
      const s = await stat(this.path(key));
      return s.isFile() ? s.size : null;
    } catch {
      return null;
    }
  }

  async putDirectory(prefix: string, dir: string): Promise<number> {
    let count = 0;
    const walk = async (d: string): Promise<void> => {
      for (const entry of await readdir(d, { withFileTypes: true })) {
        const full = join(d, entry.name);
        if (entry.isDirectory()) await walk(full);
        else {
          const rel = relative(dir, full).split(sep).join("/");
          await this.put(`${prefix}/${rel}`, createReadStream(full));
          count++;
        }
      }
    };
    await walk(dir);
    return count;
  }

  async deletePrefix(prefix: string): Promise<void> {
    await rm(this.path(prefix), { recursive: true, force: true });
  }

  /** Where the object's file is (as it lies on disk: sealed where the store above seals). */
  async localPath(key: string): Promise<string> {
    return this.path(key);
  }

  localCopy(key: string): Promise<string> {
    return this.localPath(key);
  }

  async withLocalFile<T>(key: string, use: (path: string) => Promise<T>): Promise<T> {
    return use(await this.localPath(key));
  }

  /**
   * Removes `*.part-<pid>-<time>` files a hard stop left behind mid-write (they hold no object, only disk).
   * A file still being written keeps a fresh modification time, so only ones untouched for `olderThanMs` go.
   */
  async sweepPartials(olderThanMs = 60 * 60 * 1000, now = Date.now()): Promise<number> {
    let removed = 0;
    const walk = async (d: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(d, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const full = join(d, entry.name);
        if (entry.isDirectory()) await walk(full);
        else if (PARTIAL_RE.test(entry.name)) {
          try {
            if (now - (await stat(full)).mtimeMs < olderThanMs) continue;
            await rm(full, { force: true });
            removed++;
          } catch {
            /* gone meanwhile */
          }
        }
      }
    };
    await walk(this.root);
    return removed;
  }
}

const PARTIAL_RE = /\.part-\d+-\d+$/;
