/** DPoP proofs (RFC 9449) of paired devices, and whether a token on a request needs one. */
import { createHash } from "node:crypto";
import { calculateJwkThumbprint, decodeProtectedHeader, EmbeddedJWK, jwtVerify, type JWK } from "jose";
import type { Redis } from "ioredis";
import { HttpError } from "../errors.js";
import { DPOP_PROOF_ALGORITHMS } from "./jwt-algorithms.js";

/**
 * DPoP proofs (RFC 9449) of the learning app's paired devices (ADR 0363). The device signs every request
 * with its own key (ES256 only: what Secure Enclave, Android Keystore and TPMs all hold); a token bound to
 * the key's thumbprint works only together with a fresh proof of that key.
 *
 * No server nonce: freshness comes from `iat` (at most 300 s old, 60 s ahead for clocks a little fast)
 * and `jti`, which is remembered a little longer than that window, per key.
 */

/** How old a proof may be, in seconds. */
export const DPOP_MAX_AGE_SECONDS = 300;
/** How far ahead a proof's `iat` may be, for clocks a little fast. */
export const DPOP_MAX_AHEAD_SECONDS = 60;
const JTI_SECONDS = DPOP_MAX_AGE_SECONDS + DPOP_MAX_AHEAD_SECONDS;

/** The answer to a missing or bad proof: 401, and how to do it right (RFC 9449 §7.1). */
export class DpopError extends HttpError {
  constructor(message: string) {
    super(401, "invalid_dpop_proof", message);
  }
}
/** The WWW-Authenticate challenge sent with a refused proof. */
export const DPOP_CHALLENGE = 'DPoP algs="ES256", error="invalid_dpop_proof"';

const b64sha256 = (s: string) => createHash("sha256").update(s, "ascii").digest("base64url");

/** `htu` compares scheme, host and path; query and fragment are no part of it (RFC 9449 §4.3). */
function sameTarget(htu: unknown, expected: string | readonly string[]): boolean {
  return typeof expected === "string" ? sameAddress(htu, expected) : expected.some((e) => sameAddress(htu, e));
}

function sameAddress(htu: unknown, expected: string): boolean {
  if (typeof htu !== "string") return false;
  try {
    const a = new URL(htu);
    const b = new URL(expected);
    return (
      a.protocol === b.protocol &&
      a.host.toLowerCase() === b.host.toLowerCase() &&
      a.pathname === b.pathname &&
      !a.search &&
      !a.hash
    );
  } catch {
    return false;
  }
}

/** What one proof is checked against. */
export interface ProofCheck {
  /** The `DPoP` request header. */
  proof: string | string[] | undefined;
  method: string;
  /**
   * The request's own address as the API's public origin plus path, without query; after a move to new
   * host names also the old origin's (config-host-move.ts, ownApiUrls), which passes requests on here.
   */
  url: string | readonly string[];
  /** The access token sent along, for `ath`; none at the token endpoint and the claim. */
  accessToken?: string;
  /** When the token is bound: the thumbprint the proof's key must have. */
  jkt?: string;
  now?: number;
}

/** Checks one proof and remembers its `jti`; returns the key's thumbprint. Throws DpopError. */
export async function verifyProof(redis: Redis, c: ProofCheck): Promise<string> {
  const { proof, jwk } = proofKey(c.proof);
  let payload: Record<string, unknown>;
  try {
    ({ payload } = await jwtVerify(proof, EmbeddedJWK, { typ: "dpop+jwt", algorithms: DPOP_PROOF_ALGORITHMS }));
  } catch {
    throw new DpopError("the DPoP proof's signature does not verify");
  }
  const jti = proofClaims(payload, c);
  const jkt = await calculateJwkThumbprint(jwk, "sha256");
  if (c.jkt !== undefined && jkt !== c.jkt) throw new DpopError("the DPoP proof is signed by another key");
  // Last, so a refused proof costs no memory: each proof works once.
  const fresh = await redis.set(`dpop:jti:${jkt}:${b64sha256(jti)}`, "1", "EX", JTI_SECONDS, "NX");
  if (fresh !== "OK") throw new DpopError("this DPoP proof was already used");
  return jkt;
}

/** The proof's header, before its signature is checked: typ, ES256 and a public P-256 key, nothing else. */
function proofKey(proof: ProofCheck["proof"]): { proof: string; jwk: JWK } {
  if (typeof proof !== "string" || !proof) throw new DpopError("a DPoP proof is required");
  if (proof.length > 4096) throw new DpopError("the DPoP proof is too long");
  let header: ReturnType<typeof decodeProtectedHeader>;
  try {
    header = decodeProtectedHeader(proof);
  } catch {
    throw new DpopError("the DPoP proof is not a JWT");
  }
  const jwk = header.jwk as JWK | undefined;
  if (header.typ !== "dpop+jwt" || header.alg !== "ES256" || !jwk)
    throw new DpopError("the DPoP proof needs typ dpop+jwt, alg ES256 and the public jwk");
  // Only the public point: a private key ("d") or anything else in the header is refused.
  const keys = Object.keys(jwk).sort().join(",");
  if (jwk.kty !== "EC" || jwk.crv !== "P-256" || keys !== "crv,kty,x,y")
    throw new DpopError("the DPoP key must be a public P-256 key with kty, crv, x and y only");
  return { proof, jwk };
}

/** The signed claims: fresh `iat`, this method and address, a `jti`, and `ath` for the token sent along. */
function proofClaims(payload: Record<string, unknown>, c: ProofCheck): string {
  const now = Math.floor((c.now ?? Date.now()) / 1000);
  const iat = payload.iat;
  if (typeof iat !== "number" || iat < now - DPOP_MAX_AGE_SECONDS || iat > now + DPOP_MAX_AHEAD_SECONDS)
    throw new DpopError("the DPoP proof is too old or from the future");
  if (payload.htm !== c.method.toUpperCase()) throw new DpopError("the DPoP proof is for another method");
  if (!sameTarget(payload.htu, c.url)) throw new DpopError("the DPoP proof is for another address");
  const jti = payload.jti;
  if (typeof jti !== "string" || jti.length < 16 || jti.length > 128)
    throw new DpopError("the DPoP proof needs a jti of at least 16 characters");
  if (c.accessToken !== undefined) {
    if (payload.ath !== b64sha256(c.accessToken)) throw new DpopError("the DPoP proof is for another access token");
  }
  return jti;
}

/** `Authorization: DPoP <token>` or `Bearer <token>`: the scheme and the token. */
export function authorizationOf(header: string | undefined): { scheme: "dpop" | "bearer"; token: string } | null {
  const m = /^(Bearer|DPoP)\s+(\S+)$/i.exec(header ?? "");
  if (!m) return null;
  return { scheme: m[1]!.toLowerCase() === "dpop" ? "dpop" : "bearer", token: m[2]! };
}

/** What checkTokenBinding looks at: the request, the API's own addresses, and the token with its claims. */
export interface TokenBinding {
  req: { method: string; url: string; headers: Record<string, string | string[] | undefined> };
  apiUrl: string | readonly string[];
  scheme: "dpop" | "bearer";
  token: string;
  claims: { dpop?: string };
}

/**
 * A token on a request (REST or MCP): a device's token needs `DPoP` and a fresh proof of the device's
 * key; an unbound token stays a Bearer token. Throws DpopError or HttpError(401, "invalid_token").
 */
export async function checkTokenBinding(redis: Redis, b: TokenBinding): Promise<void> {
  const { req, apiUrl, scheme, token, claims } = b;
  if (!claims.dpop) {
    if (scheme === "dpop")
      throw new HttpError(401, "invalid_token", "this token is not bound to a key: send it as a Bearer token");
    return;
  }
  if (scheme !== "dpop")
    throw new HttpError(
      401,
      "invalid_token",
      "this token is bound to a device key: send it with the DPoP scheme and a proof",
    );
  const path = req.url.split("?")[0] ?? "/";
  await verifyProof(redis, {
    proof: req.headers.dpop,
    method: req.method,
    url: [apiUrl].flat().map((u) => `${u.replace(/\/+$/, "")}${path}`),
    accessToken: token,
    jkt: claims.dpop,
  });
}
