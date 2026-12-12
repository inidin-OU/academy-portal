// Guard (ADR 0619): the root secret JWT_SECRET is read only where the purpose keys are made from it.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Every signature, HMAC and the session token use a key of their own purpose (crypto/purpose-keys.ts). A new use of
 * `config.jwtSecret` or `JWT_SECRET` elsewhere would bring back one secret for many purposes: take a key from
 * `config.keys` instead, or add a purpose (a new label) there.
 */

const src = fileURLToPath(new URL("../src/", import.meta.url));
/** Where the root may appear: its setting, the parsing of the settings, and the derivation. */
const ALLOWED = new Set(["config.ts", "config-server.ts", "crypto/purpose-keys.ts"]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(ts|mts|js|mjs)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

describe("the root secret (ADR 0619)", () => {
  it("is read only where the purpose keys are made", () => {
    const found = files(src).flatMap((path) => {
      const rel = relative(src, path).replace(/\\/g, "/");
      const text = readFileSync(path, "utf8");
      const uses = /\bjwtSecret\b|\bJWT_SECRET\b/.test(text);
      return uses && !ALLOWED.has(rel) ? [rel] : [];
    });
    expect(found, "use a purpose key from config.keys (crypto/purpose-keys.ts) instead").toEqual([]);
  });

  it("never reaches the config as jwtSecret", () => {
    const text = readFileSync(join(src, "config-server.ts"), "utf8");
    expect(text).not.toMatch(/\bjwtSecret\b/);
  });
});
