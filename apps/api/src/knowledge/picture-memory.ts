// Decorations remembered per organisation: a logo or a divider seen before isn't described again.
import { createHash } from "node:crypto";
import type { Redis } from "ioredis";
import { debugIgnored } from "../logging/ignored.js";

/**
 * Pictures an organisation's describer called decoration (a logo, an icon, a divider, a background),
 * remembered for that organisation only, so the same logo in its next documents isn't sent to the model
 * again (ADR 0541). Only the picture's hash is kept, never a description: nothing of the documents is
 * stored here. Pictures with content are described every time.
 *
 * One Redis set per organisation (`kpic:deco:<tenant>`), never shared between organisations. It lives
 * at most DECORATION_DAYS from its first entry, then starts afresh; erasing the organisation deletes it
 * at once. Hashes are never logged and never leave the server.
 */

export const DECORATION_DAYS = 30;
/** Enough for any organisation's logos and templates; a set this full takes no more. */
export const DECORATION_MAX = 5000;

export const decorationKey = (tenantId: string) => `kpic:deco:${tenantId}`;

/** The hash a picture is remembered by: of the redrawn PNG, so the same picture gives the same hash. */
export const pictureHash = (png: Buffer) => createHash("sha256").update(png).digest("hex");

export interface DecorationMemory {
  /** Whether the organisation's describer called this picture decoration before. */
  known(tenantId: string, png: Buffer): Promise<boolean>;
  remember(tenantId: string, png: Buffer): Promise<void>;
}

// Adds the hash unless the set is full; the set's lifetime starts with its first entry and isn't
// extended by later ones (EXPIRE … NX needs Redis 7, this works on any).
const REMEMBER = `
if redis.call('SCARD', KEYS[1]) < tonumber(ARGV[3]) then redis.call('SADD', KEYS[1], ARGV[1]) end
if redis.call('TTL', KEYS[1]) == -1 then redis.call('EXPIRE', KEYS[1], tonumber(ARGV[2])) end
return 1`;

/** The memory in Redis. A Redis error counts as not known: the picture is then described as before. */
export function decorationMemory(redis: Redis): DecorationMemory {
  return {
    async known(tenantId, png) {
      try {
        return (await redis.sismember(decorationKey(tenantId), pictureHash(png))) === 1;
      } catch {
        return false;
      }
    },
    async remember(tenantId, png) {
      await redis
        .eval(REMEMBER, 1, decorationKey(tenantId), pictureHash(png), DECORATION_DAYS * 86400, DECORATION_MAX)
        .catch(
          debugIgnored("knowledge.picture-memory", "a decoration not remembered is only described again next time"),
        );
    },
  };
}

/** When the organisation is erased: its memory goes with it (if that fails, it expires by itself). */
export async function forgetDecorations(
  redis: Redis,
  tenantId: string,
  log: { warn(obj: unknown, msg?: string): void },
): Promise<void> {
  await redis
    .del(decorationKey(tenantId))
    .catch((err: unknown) =>
      log.warn({ err }, "picture memory of an erased organisation not deleted (it expires by itself)"),
    );
}
