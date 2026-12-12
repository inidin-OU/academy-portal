/**
 * Guard for recorded signature algorithms (post-quantum plan, package 2c, H5; ADR 0623): a badge always records
 * its cryptosuite and key, so a later switch (ML-DSA) needs no data migration and old credentials stay verifiable.
 * Fails on a new insert that leaves the suite out, and on a suite that isn't what it claims.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BADGE_SUITES, badgeSuite, CURRENT_BADGE_SUITE } from "../src/interop/badge-suites.js";

const SRC = join(import.meta.dirname, "../src");

/** Every .ts file under a folder. */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith(".ts") ? [path] : [];
  });
}

/** Every `insert into <table> (columns)` in the API's code, with its file. */
function inserts(table: string): { file: string; columns: string }[] {
  const found: { file: string; columns: string }[] = [];
  for (const file of files(SRC)) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(new RegExp(`insert into ${table}\\s*\\(([^)]*)\\)`, "gi")))
      found.push({ file: file.slice(SRC.length + 1), columns: m[1]! });
  }
  return found;
}

describe("recorded signature algorithms", () => {
  it("every badge and every issuer key is written with its cryptosuite (and a badge with its key id)", () => {
    const badges = inserts("badges");
    const keys = inserts("badge_issuer_keys");
    expect(badges.length).toBeGreaterThan(0);
    expect(keys.length).toBeGreaterThan(0);
    for (const b of badges) expect(b.columns, b.file).toMatch(/\bsuite\b[\s\S]*\bkid\b|\bkid\b[\s\S]*\bsuite\b/);
    for (const k of keys) expect(k.columns, k.file).toMatch(/\bsuite\b/);
  });

  it("every badge suite names an asymmetric algorithm, and an unknown suite is none", () => {
    expect(badgeSuite(CURRENT_BADGE_SUITE)?.alg).toBe("EdDSA");
    for (const suite of Object.values(BADGE_SUITES)) expect(suite.alg).not.toMatch(/^HS|^none$/i);
    expect(badgeSuite("future-suite")).toBeNull();
    expect(badgeSuite("constructor")).toBeNull();
    expect(badgeSuite(null)).toBeNull();
  });
});
