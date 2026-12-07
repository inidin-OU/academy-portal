import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ConnectorError, type ConnectorConfig } from "@academy/connector-protocol";
import type { PortalClient } from "./portal";

/** A file for the portal to read (portal ADR 0475): spooled to disk, then sent in one request or in parts. */
export async function sendFile(
  portal: PortalClient,
  limits: ConnectorConfig["limits"],
  contentPath: string,
  partsPath: string,
  file: { name: string; size?: number | null; mime?: string | null; stream: Readable },
): Promise<void> {
  if (file.size && file.size > limits.maxFileBytes)
    throw new ConnectorError("too_large", `${file.name} is larger than the portal takes`);
  const spooled = await spool(file.stream, limits.maxFileBytes);
  try {
    await portal.uploadFile(contentPath, partsPath, spooled, file.mime ?? "application/octet-stream");
  } finally {
    await rm(spooled.dir, { recursive: true, force: true });
  }
}

/**
 * A file written to the connector's own disk as it is read, with its SHA-256 (portal ADR 0475): so
 * it can be sent in parts, each again after a failure, without reading the source twice. Deleted
 * once sent.
 */
async function spool(
  stream: Readable,
  max: number,
): Promise<{ dir: string; path: string; size: number; sha256: string }> {
  const dir = await mkdtemp(join(tmpdir(), "academy-connector-"));
  const path = join(dir, "file");
  const hash = createHash("sha256");
  let size = 0;
  const count = new Transform({
    transform(chunk: Buffer, _enc, done) {
      size += chunk.length;
      hash.update(chunk);
      done(size > max ? new ConnectorError("too_large", "the file is larger than the portal takes") : null, chunk);
    },
  });
  try {
    await pipeline(stream, count, createWriteStream(path, { mode: 0o600 }));
  } catch (err) {
    await rm(dir, { recursive: true, force: true });
    throw err;
  }
  return { dir, path, size, sha256: hash.digest("hex") };
}

export async function collect(stream: Readable, max: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    size += (chunk as Buffer).length;
    if (size > max) throw new ConnectorError("too_large", "the file is too large");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}
