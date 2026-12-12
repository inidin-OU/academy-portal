// Session tokens signed before the switch to one key per purpose still verify while its overlap lasts (ADR 0619).
import { createHmac, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { PurposeKey } from "../crypto/purpose-keys.js";

/**
 * Sessions are HS256 JWTs (@fastify/jwt) signed with the session key. A token signed with the root before ADR 0619
 * fails that check; while the overlap lasts (`PurposeKey.accepted`) it is checked here with the old key instead:
 * HS256 only, signature in constant time, not expired. After the overlap only the session key counts, and a
 * session of 8 hours never outlives the overlap of 14 days.
 */

type Header = { alg?: unknown; typ?: unknown };
type Payload = { exp?: unknown; nbf?: unknown };

const parse = <T>(part: string): T | null => {
  try {
    const v = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as unknown;
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as T) : null;
  } catch {
    return null;
  }
};

/** The claims of an HS256 token signed with `key`, unexpired; else null. */
export function verifyHs256(token: string, key: string, now = Date.now()): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [head, body, sig] = parts as [string, string, string];
  const header = parse<Header>(head);
  if (!header || header.alg !== "HS256") return null;
  const given = Buffer.from(sig, "base64url");
  const expected = createHmac("sha256", key).update(`${head}.${body}`).digest();
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const claims = parse<Payload & Record<string, unknown>>(body);
  if (!claims) return null;
  const seconds = now / 1000;
  if (typeof claims.exp !== "number" || claims.exp <= seconds) return null;
  if (typeof claims.nbf === "number" && claims.nbf > seconds) return null;
  return claims;
}

/**
 * Wraps `app.jwt.verify`: what the session key refuses is tried with the older accepted keys (only during the
 * overlap). Signing is untouched: every new token carries the session key.
 */
export function acceptOlderSessionKeys(app: FastifyInstance, key: PurposeKey): void {
  const verify = app.jwt.verify.bind(app.jwt) as (token: string, ...rest: unknown[]) => unknown;
  const wrapped = (token: string, ...rest: unknown[]) => {
    try {
      return verify(token, ...rest);
    } catch (err) {
      // A callback-style call, or no older key accepted now: the session key's answer stands.
      const older = key.accepted().slice(1);
      if (rest.some((r) => typeof r === "function") || older.length === 0) throw err;
      for (const k of older) {
        const claims = verifyHs256(token, k);
        if (claims) return claims;
      }
      throw err;
    }
  };
  (app.jwt as { verify: unknown }).verify = wrapped;
}
