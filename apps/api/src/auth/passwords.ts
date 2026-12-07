/**
 * Password hashes (scrypt) and the password policy.
 *
 * The admin console keeps this file as an exact copy for its team's sign-in (its copies.json, checked by its
 * scripts/copy-check.mjs in every lint). So it imports nothing but node:crypto; after a change here, take it over
 * there with `node scripts/copy-check.mjs --from <portal checkout>`.
 */
import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

const scrypt = (password: string, salt: Buffer, keylen: number, opts: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) =>
    scryptCb(password, salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key))),
  );

/** OWASP-recommended scrypt cost (N=2^15, r=8, p=3: 32 MiB, about 0.1 s). */
const PARAMS = { N: 2 ** 15, r: 8, p: 3 };
const KEYLEN = 32;
const SALT_BYTES = 16;
const PROFILE = `scrypt$${PARAMS.N}$${PARAMS.r}$${PARAMS.p}$`;
// The historical wire format contains 24 base64 characters for the salt and 44 for the digest.
const RECORD_LENGTH = PROFILE.length + 24 + 1 + 44;

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return scrypt(password.normalize("NFKC"), salt, KEYLEN, { ...PARAMS, maxmem: 256 * PARAMS.N * PARAMS.r });
}

/** Write the versioned profile issued by the portal and console since password sign-in was introduced. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await derive(password, salt);
  return `${PROFILE}${salt.toString("base64")}$${key.toString("base64")}`;
}

/** Verify a known profile using fixed costs. Retain its reader when introducing a new writer profile. */
export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored) {
    // Same work as a real check, so response times don't reveal which accounts have a password.
    await hashPassword(password);
    return false;
  }
  if (stored.length !== RECORD_LENGTH || !stored.startsWith(PROFILE)) return false;
  const [saltText, digestText] = stored.slice(PROFILE.length).split("$");
  if (saltText?.length !== 24 || digestText?.length !== 44) return false;
  const salt = Buffer.from(saltText, "base64");
  const digest = Buffer.from(digestText, "base64");
  if (salt.length !== SALT_BYTES || digest.length !== KEYLEN) return false;
  if (salt.toString("base64") !== saltText || digest.toString("base64") !== digestText) return false;
  return timingSafeEqual(await derive(password, salt), digest);
}

/** Policy beyond length: not the email itself, not a few notoriously common choices. */
export function passwordProblem(password: string, email: string): string | null {
  const p = password.toLowerCase();
  if (p === email.toLowerCase() || p === email.split("@")[0]!.toLowerCase()) return "password_like_email";
  if (/^(.)\1+$/.test(password) || COMMON.has(p)) return "password_too_common";
  return null;
}

const COMMON = new Set([
  "1234567890",
  "12345678910",
  "0123456789",
  "qwertyuiop",
  "password12",
  "password123",
  "passwort123",
  "motdepasse",
  "contraseña",
  "iloveyou12",
  "qwerty1234",
  "1q2w3e4r5t",
  "abcdefghij",
  "letmein123",
  "welcome123",
  "admin12345",
]);
