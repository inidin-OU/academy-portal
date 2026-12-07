/**
 * A large upload sent in parts (portal ADR 0475): its SHA-256 is worked out first, slice by slice,
 * then size and hash are announced and the parts go one after the other, each tried again with a
 * pause when it fails; after an interruption it goes on where the portal stands.
 */
import type { KnowledgeUploadView } from "@academy/contracts";
import { ApiRequestError } from "../api-base";
import { post, request, uploadWithProgress } from "../api-core";
import { Sha256 } from "../sha256";

/** Files up to this size go in one request. */
export const SINGLE_UPLOAD_BYTES = 32 * 1024 * 1024;
const SLICE = 8 * 1024 * 1024;
const ATTEMPTS = 6;

interface PartsState {
  size: number;
  received: number;
  partBytes: number;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function hashOf(file: Blob, onProgress?: (fraction: number) => void): Promise<string> {
  const h = new Sha256();
  for (let at = 0; at < file.size; at += SLICE) {
    h.update(new Uint8Array(await file.slice(at, at + SLICE).arrayBuffer()));
    onProgress?.(Math.min(1, (at + SLICE) / file.size));
  }
  return h.hex();
}

/** Sends `file` to the knowledge upload `id` in parts, reporting progress; resolves with the upload. */
export async function sendInParts(
  token: string,
  id: string,
  file: Blob,
  onProgress?: (fraction: number) => void,
): Promise<{ upload: KnowledgeUploadView }> {
  const path = `/v1/knowledge/uploads/${id}/content/parts`;
  // A tenth of the bar for the hash, the rest for the bytes.
  const sha256 = await hashOf(file, (f) => onProgress?.(f * 0.1));
  let { parts } = await post<{ parts: PartsState }>(path, { size: file.size, sha256 }, token);
  for (let failed = 0; ;) {
    const from = parts.received;
    const to = Math.min(file.size, from + parts.partBytes);
    try {
      const sent = await uploadWithProgress<{ parts: PartsState & { done: boolean }; upload?: KnowledgeUploadView }>(
        `${path}?offset=${from}`,
        token,
        new Blob([file.slice(from, to)], { type: "application/octet-stream" }),
        { onProgress: (f) => onProgress?.(0.1 + (0.9 * (from + f * (to - from))) / file.size) },
      );
      if (sent.parts.done && sent.upload) return { upload: sent.upload };
      parts = sent.parts;
      failed = 0;
    } catch (err) {
      const again =
        err instanceof ApiRequestError && (err.status === 0 || err.status >= 500 || err.code === "offset_mismatch");
      if (!again || ++failed >= ATTEMPTS) throw err;
      await wait(Math.min(30_000, 1000 * 2 ** failed));
      parts = (await request<{ parts: PartsState }>(path, { token })).parts;
    }
  }
}
