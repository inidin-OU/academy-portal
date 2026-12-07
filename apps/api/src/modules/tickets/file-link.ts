import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

/*
 * A ticket's attachment the admin console's team opens (the console's ADR 0004, here ADR 0457): the
 * console signs a link that lives five minutes, this portal serves the file after checking it. The
 * key is derived from the key both have, CONSOLE_KMS_KEY, for this purpose only (HKDF-SHA256, info
 * "ticket-file-link"): the same as the console's ticket-file-link.ts.
 */

const FILE_LINK_SECONDS = 300;

const linkKey = (consoleKey: Buffer) =>
  Buffer.from(hkdfSync("sha256", consoleKey, Buffer.alloc(0), "ticket-file-link", 32));

/** Whether a link is the console's and still valid. */
export function fileLinkValid(consoleKey: Buffer, fileId: string, exp: number, sig: string, now = Date.now()): boolean {
  if (!Number.isInteger(exp) || exp * 1000 < now || exp * 1000 > now + (FILE_LINK_SECONDS + 60) * 1000) return false;
  const want = Buffer.from(createHmac("sha256", linkKey(consoleKey)).update(`${fileId}.${exp}`).digest("base64url"));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}
