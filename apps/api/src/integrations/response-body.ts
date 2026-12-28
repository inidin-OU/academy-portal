// An outside service's answer read up to a limit: a body larger than allowed is refused, not read whole.
import { ignoreCancelFailure } from "../logging/ignored.js";
/** Collect bounded HTTP responses for file downloads and provider JSON. */
type Refused = { ok: false; status: 413 | 502; reason: string };

/** Cancels an oversized response as soon as its header or the bytes received exceed the limit. */
export async function readCappedResponse(res: Response, maxBytes: number): Promise<Buffer | Refused> {
  const tooLarge = { ok: false, status: 413, reason: "larger than the limit" } as const;
  if (Number(res.headers.get("content-length")) > maxBytes) {
    await res.body?.cancel().catch(ignoreCancelFailure);
    return tooLarge;
  }
  if (!res.body) return Buffer.alloc(0);
  const chunks: Buffer[] = [];
  let size = 0;
  const reader = res.body.getReader();
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) return Buffer.concat(chunks, size);
      if (part.value.byteLength > maxBytes - size) {
        await reader.cancel().catch(ignoreCancelFailure);
        return tooLarge;
      }
      size += part.value.byteLength;
      if (part.value.byteLength) chunks.push(Buffer.from(part.value));
    }
  } catch {
    return { ok: false, status: 502, reason: "the download broke off" };
  } finally {
    reader.releaseLock();
  }
}
