/**
 * Check uploads for malware and Content Credentials before callers publish them (ADR 0317).
 * Production rejects recognized media and AI-declared files whose format the signer cannot handle.
 * Ordinary unmarked attachments keep their original bytes. Supported media retain existing credentials,
 * and the returned AI flag combines the sender's declaration with the credential inspection.
 */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";
import type { ObjectStore } from "../storage/store.js";
import { scanStoredUpload, scanUpload } from "../security/upload-scan.js";
import { C2PA_TYPES } from "./provenance-library.js";
import { requireSupportedFormat } from "./provenance-policy.js";
import {
  inspectCredentials,
  markUploadedFile,
  markUploadedMedia,
  mediaType,
  SIGNER_MAX_BYTES,
  type ContentCredentialsConfig,
} from "./provenance.js";
import { debugIgnored, ignoreDeleteFailure } from "../logging/ignored.js";

/** The header a raw upload says it with: `1` or `true`. */
export const AI_GENERATED_HEADER = "x-ai-generated";

export const declaredAi = (headers: Record<string, string | string[] | undefined>): boolean =>
  /^(1|true)$/i.test(String(headers[AI_GENERATED_HEADER] ?? "").trim());

async function read(body: Readable, max: number): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of body) {
    parts.push(chunk as Buffer);
    size += (chunk as Buffer).length;
    if (size >= max) {
      body.destroy();
      break;
    }
  }
  return Buffer.concat(parts);
}

/** Decide whether to inspect the full upload after sniffing its format and applying production policy. */
function inspectableUpload(config: ContentCredentialsConfig, type: string | null, bytes: number, declared: boolean) {
  if (type && C2PA_TYPES.has(type)) return true;
  if (type || declared)
    requireSupportedFormat(config, { info: { generator: "uploaded", kind: "upload" }, mediaType: type, bytes });
  return false;
}

/**
 * An upload in memory: checked, signed where its uploader calls it AI-made. Answers the bytes to
 * keep and whether the file counts as AI-made.
 */
export async function checkUpload(
  config: ContentCredentialsConfig,
  data: Buffer,
  declared: boolean,
): Promise<{ data: Buffer; ai: boolean }> {
  // Scanned for malware first, whatever it is (ADR 0407).
  await scanUpload(data, "upload");
  const type = mediaType(data);
  if (!inspectableUpload(config, type, data.length, declared)) return { data, ai: declared };
  const marked = await markUploadedMedia(config, data, { declaredAi: declared });
  return { data: marked.data, ai: marked.ai };
}

/**
 * An upload that was streamed into the store: read back, checked, and written again where it was
 * signed (then with its new size and hash; `sha256` is null where the file stayed as it was). A
 * file past what is read into memory (100 MB) is read and signed where it lies, on the disk (ADR
 * 0320). Where the file may not be taken (production, no key), it is removed from the store before
 * the error goes on.
 */
export async function checkStoredUpload(
  deps: { config: ContentCredentialsConfig; store: ObjectStore },
  key: string,
  bytes: number,
  declared: boolean,
): Promise<{ ai: boolean; bytes: number; sha256: string | null }> {
  const same = (ai: boolean) => ({ ai, bytes, sha256: null });
  // Scanned for malware first, whatever it is; refused and removed from the store when it may not be kept (ADR 0407).
  await scanStoredUpload(deps.store, key, bytes, "upload");
  const head = await deps.store.get(key);
  if (!head) return same(declared);
  const type = mediaType(await read(head, 64));
  try {
    if (!inspectableUpload(deps.config, type, bytes, declared)) return same(declared);
  } catch (error) {
    await deps.store.deletePrefix(key);
    throw error;
  }
  // One at a time: a file is read whole into memory, or hashed from the disk, and uploads arriving together shan't fill either.
  const work = bytes > SIGNER_MAX_BYTES ? markOnDisk : readAndMark;
  const turn = queue.then(
    () => work(deps, key, bytes, declared),
    () => work(deps, key, bytes, declared),
  );
  queue = turn.then(
    () => undefined,
    () => undefined,
  );
  return turn;
}

let queue: Promise<void> = Promise.resolve();

async function readAndMark(
  deps: { config: ContentCredentialsConfig; store: ObjectStore },
  key: string,
  bytes: number,
  declared: boolean,
): Promise<{ ai: boolean; bytes: number; sha256: string | null }> {
  const same = (ai: boolean) => ({ ai, bytes, sha256: null });
  const body = await deps.store.get(key);
  if (!body) return same(declared);
  const data = await read(body, SIGNER_MAX_BYTES + 1);
  try {
    const marked = await markUploadedMedia(deps.config, data, { declaredAi: declared });
    if (marked.data === data) return same(marked.ai);
    const put = await deps.store.put(key, marked.data);
    return { ai: marked.ai, bytes: put.bytes, sha256: createHash("sha256").update(marked.data).digest("hex") };
  } catch (err) {
    await deps.store.deletePrefix(key).catch(ignoreDeleteFailure);
    throw err;
  }
}

/** A large upload: read and signed where it lies; the signed copy takes its place in the store. */
async function markOnDisk(
  deps: { config: ContentCredentialsConfig; store: ObjectStore },
  key: string,
  bytes: number,
  declared: boolean,
): Promise<{ ai: boolean; bytes: number; sha256: string | null }> {
  const dir = await mkdtemp(join(tmpdir(), "c2pa-upload-"));
  try {
    const marked = await markUploadedFile(deps.config, await deps.store.localCopy(key, dir), join(dir, "signed"), {
      declaredAi: declared,
    });
    if (!marked.signed) return { ai: marked.ai, bytes, sha256: null };
    // Hashed in a pass of its own: a listener on the stream that is being stored would take pieces from it.
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(marked.signed)) hash.update(chunk as Buffer);
    const put = await deps.store.put(key, createReadStream(marked.signed));
    return { ai: marked.ai, bytes: put.bytes, sha256: hash.digest("hex") };
  } catch (err) {
    await deps.store.deletePrefix(key).catch(ignoreDeleteFailure);
    throw err;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(
      debugIgnored("files.temp-remove", "a temporary folder that can't be removed is left to the system's cleanup"),
    );
  }
}

/** How many pictures, sounds and films of a package are read: enough for any real one, and an end for a made-up one. */
const PACKAGE_FILES_READ = 2000;

/**
 * A learning package's files (ADR 0320): whether any picture, sound or film inside carries Content
 * Credentials saying a model made it. The files stay as they came: a package is one work, played by
 * its own pages, and changing a file inside could break it.
 */
export async function packageHoldsAiMedia(
  config: ContentCredentialsConfig,
  files: { name: string; data: Buffer }[],
  log?: { warn(obj: unknown, msg?: string): void },
): Promise<{ ai: boolean; complete: boolean }> {
  let read = 0,
    unread = 0;
  for (const f of files) {
    if (!/\.(jpe?g|png|mp4|m4v|m4a|mp3|wav)$/i.test(f.name) || f.data.length > SIGNER_MAX_BYTES) continue;
    const type = mediaType(f.data);
    if (!type || !C2PA_TYPES.has(type)) continue;
    // Past the end, or a file that couldn't be read: not "no AI" but not fully checked.
    if (++read > PACKAGE_FILES_READ) {
      unread++;
      break;
    }
    const seen = await inspectCredentials(config, f.data).catch((err: unknown) => {
      unread++;
      log?.warn({ err, file: f.name }, "a file of a learning package could not be read for Content Credentials");
      return null;
    });
    if (seen?.ai) return { ai: true, complete: true };
  }
  if (unread) log?.warn({ limit: PACKAGE_FILES_READ }, "a learning package was not fully checked for AI-made media");
  return { ai: false, complete: unread === 0 };
}
