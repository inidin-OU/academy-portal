import { createHash } from "node:crypto";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * A fixed address of its own for a test file's calls to POST /v1/oauth/register, as Fastify
 * inject's `remoteAddress`. Registering is limited per address (20 an hour, modules/mcp/oauth/registration.ts);
 * every test runs from 127.0.0.1 otherwise, so files sharing a worker's Redis shared that limit and
 * whichever ran later got 429 (main run 1852). Derived from the file's name, so it is the same on
 * every run; `part` gives a test a second address of its own.
 */
export function clientAddress(fileUrl: string, part = ""): string {
  const h = createHash("sha256")
    .update(basename(fileURLToPath(fileUrl)) + part)
    .digest();
  return `10.${h[0]}.${h[1]}.${(h[2]! % 254) + 1}`;
}
