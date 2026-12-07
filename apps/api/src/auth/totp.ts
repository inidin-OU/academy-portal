/**
 * The second sign-in step: TOTP codes (RFC 6238) from an authenticator app and one-time recovery codes.
 *
 * The admin console keeps this file as an exact copy for its team's sign-in (its copies.json, checked by its
 * scripts/copy-check.mjs in every lint). So it imports nothing but node:crypto; after a change here, take it over
 * there with `node scripts/copy-check.mjs --from <portal checkout>`.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** RFC 4648 base32, the encoding authenticator apps expect for secrets. */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Encodes secret bytes in the alphabet used by authenticator apps. */
export function base32Encode(buf: Buffer): string {
  let bits = 0,
    value = 0,
    out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** Decodes a formatted authenticator secret into the bytes used for one-time codes. */
export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0,
    value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error("invalid base32");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** 160 random bits, as RFC 4226 recommends for HMAC-SHA1. */
export const newTotpSecret = () => base32Encode(randomBytes(20));

const STEP_SECONDS = 30;
const DIGITS = 6;

/** RFC 4226 HOTP: HMAC-SHA1 over the counter, dynamically truncated to six digits. */
export function hotp(secret: Buffer, counter: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", secret).update(msg).digest();
  const offset = mac[mac.length - 1]! & 0xf;
  const n = (mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS;
  return n.toString().padStart(DIGITS, "0");
}

/** Returns the TOTP counter for the supplied Unix time in milliseconds. */
export const totpStep = (now = Date.now()) => Math.floor(now / 1000 / STEP_SECONDS);

/**
 * Checks a six-digit code against the current time step and one step either side (clock drift).
 * Returns the matching step, so the caller can refuse the same code a second time, or null.
 */
export function verifyTotp(secret: string, code: string, now = Date.now()): number | null {
  const digits = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(digits)) return null;
  const key = base32Decode(secret);
  const step = totpStep(now);
  let match: number | null = null;
  // Every candidate is compared, so timing doesn't reveal which window matched.
  for (const s of [step - 1, step, step + 1]) {
    if (timingSafeEqual(Buffer.from(hotp(key, s)), Buffer.from(digits)) && match === null) match = s;
  }
  return match;
}

/** The link authenticator apps read from the QR code (Google Authenticator key-uri format). */
export function totpUri(secret: string, account: string, issuer: string): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  // encodeURIComponent, not URLSearchParams: some apps show a "+" for a space literally.
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
}

// ── Recovery codes ──────────────────────────────────────────────────────────

/** Ten codes like `k7m2-x9qa-4t`: 50 random bits each, easy to read out and type. */
export function newRecoveryCodes(count = 10): string[] {
  return Array.from({ length: count }, () => {
    const raw = base32Encode(randomBytes(7)).slice(0, 10).toLowerCase();
    return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
  });
}

/** Case, spaces and dashes don't matter when a code is typed back. */
export const hashRecoveryCode = (code: string) =>
  createHash("sha256")
    .update(code.toLowerCase().replace(/[^a-z0-9]/g, ""))
    .digest("hex");
