/** Signed, short-lived capability tokens that open media and other files by URL path. */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { PurposeKey } from "../crypto/purpose-keys.js";

/**
 * Short-lived capability tokens for media files. They live in the URL path
 * (`/v1/media/{token}/hls/master.m3u8`) so that HLS players resolve relative
 * segment URLs under the same token, and CDNs can cache by path.
 */
export interface MediaClaims {
  /** video asset id */
  a: string;
  /** tenant id */
  t: string;
  /** expiry, epoch seconds */
  e: number;
  /** 1: open to anyone signed in, as a listed course's preview film; else only to the token's organisation (ADR 0337). */
  o?: 1;
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");

/** What a token opens: video files, or a presentation's files. A token for one never opens the other. */
export type TokenPurpose =
  "media" | "presentation" | "live_file" | "course_file" | "scorm" | "submission_file" | "learning_package";

/**
 * Long-lived tokens end on the next full hour after their time, so the same file gets the same
 * address for an hour: pages that ask again while something is being prepared would otherwise get
 * a new address each time, and a player given a new address starts the film again.
 */
function signClaims(
  secret: PurposeKey,
  purpose: TokenPurpose,
  ttlSeconds: number,
  claims: Omit<MediaClaims, "e">,
): string {
  const end = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = b64(
    JSON.stringify({
      a: claims.a,
      t: claims.t,
      e: ttlSeconds >= 2 * 3600 ? Math.ceil(end / 3600) * 3600 : end,
      ...(claims.o ? { o: 1 } : {}),
    }),
  );
  return `${payload}.${b64(createHmac("sha256", secret.key).update(`${purpose}:${payload}`).digest())}`;
}

/** A token for one file of the given purpose, open only to the token's organisation. */
export function signMediaToken(
  secret: PurposeKey,
  assetId: string,
  tenantId: string,
  ttlSeconds = 4 * 3600,
  purpose: TokenPurpose = "media",
): string {
  return signClaims(secret, purpose, ttlSeconds, { a: assetId, t: tenantId });
}

/** A media token open to anyone signed in: a listed course's preview film (ADR 0337). */
export function signOpenMediaToken(
  secret: PurposeKey,
  assetId: string,
  tenantId: string,
  ttlSeconds = 4 * 3600,
): string {
  return signClaims(secret, "media", ttlSeconds, { a: assetId, t: tenantId, o: 1 });
}

/** The claims of a valid, unexpired token for the purpose, else null. */
export function verifyMediaToken(
  secret: PurposeKey,
  token: string,
  purpose: TokenPurpose = "media",
): MediaClaims | null {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const given = Buffer.from(sig, "base64url");
  // The media key, and the old one while the switch's overlap lasts (ADR 0619).
  const signed = secret.accepted().some((key) => {
    const expected = createHmac("sha256", key).update(`${purpose}:${payload}`).digest();
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  if (!signed) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString()) as MediaClaims;
    if (
      typeof claims.a !== "string" ||
      typeof claims.t !== "string" ||
      typeof claims.e !== "number" ||
      (claims.o !== undefined && claims.o !== 1)
    )
      return null;
    return claims.e * 1000 > Date.now() ? claims : null;
  } catch {
    return null;
  }
}
