/**
 * Guard for the algorithm allow-lists (post-quantum plan, package 2b): every jwtVerify in the API names the
 * algorithms it takes, so no token picks its own (none, HMAC with a public key, anything unplanned); 2c (ADR 0623)
 * adds: the list comes from jwt-algorithms.ts (or a suite's recorded algorithm), never a literal written at the call,
 * and the other JOSE verify functions are held to the same rule.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ASYMMETRIC_JWT_ALGORITHMS,
  DPOP_PROOF_ALGORITHMS,
  LTI_TOKEN_ALGORITHMS,
  MICROSOFT_TOKEN_ALGORITHMS,
  OIDC_ID_TOKEN_ALGORITHMS,
  oidcIdTokenAlgorithms,
} from "../src/auth/jwt-algorithms.js";

const SRC = join(import.meta.dirname, "../src");

/** Every .ts file under a folder. */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith(".ts") ? [path] : [];
  });
}

/** The text of one call, from its "(" to the matching ")". */
function callText(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")" && --depth === 0) return text.slice(open, i + 1);
  }
  return text.slice(open);
}

describe("jwt algorithm allow-lists", () => {
  it("every jwtVerify (and compact/flattened/general verify) names its algorithms, from the one place", () => {
    const missing: string[] = [];
    const literal: string[] = [];
    let calls = 0;
    for (const file of files(SRC)) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/\b(jwtVerify|compactVerify|flattenedVerify|generalVerify)\(/g)) {
        calls++;
        const call = callText(text, m.index + m[1]!.length);
        const where = `${file.slice(SRC.length + 1)}:${text.slice(0, m.index).split("\n").length}`;
        if (!/\balgorithms:/.test(call)) missing.push(where);
        // A list written at the call drifts from the others: it belongs in jwt-algorithms.ts.
        else if (/\balgorithms:\s*\[\s*["'`]/.test(call)) literal.push(where);
      }
    }
    expect(calls).toBeGreaterThan(5);
    expect(missing).toEqual([]);
    expect(literal).toEqual([]);
  });

  it("the lists take no symmetric algorithm and no none", () => {
    for (const alg of [
      ...ASYMMETRIC_JWT_ALGORITHMS,
      ...OIDC_ID_TOKEN_ALGORITHMS,
      ...MICROSOFT_TOKEN_ALGORITHMS,
      ...LTI_TOKEN_ALGORITHMS,
      ...DPOP_PROOF_ALGORITHMS,
    ]) {
      expect(alg).not.toMatch(/^HS|^none$/i);
    }
  });

  it("OIDC_ID_TOKEN_ALGORITHMS: the default when unset, a narrower list when set, HS* and none refused", () => {
    expect(oidcIdTokenAlgorithms(undefined)).toEqual(OIDC_ID_TOKEN_ALGORITHMS);
    expect(oidcIdTokenAlgorithms(" ")).toEqual(OIDC_ID_TOKEN_ALGORITHMS);
    expect(oidcIdTokenAlgorithms("RS256, ES256,RS256")).toEqual(["RS256", "ES256"]);
    expect(oidcIdTokenAlgorithms("RS256,ML-DSA-65")).toEqual(["RS256", "ML-DSA-65"]);
    expect(() => oidcIdTokenAlgorithms("RS256,HS256")).toThrow(/HS256 can't be allowed/);
    expect(() => oidcIdTokenAlgorithms("none")).toThrow(/none can't be allowed/);
  });
});
