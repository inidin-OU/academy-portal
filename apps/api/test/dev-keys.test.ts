// Runs the shared development-key cases and checks the published fingerprints of their inputs.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { developmentKeysAllowed } from "../src/dev-keys.js";

/*
 * The rule for development keys, the same in the portal and the admin console: both test
 * src/dev-keys.ts against these cases, and both files are kept word for word alike in the two
 * repositories. docs/development-keys.md names their SHA-256: a change to one shows here until the
 * document, and with it the other repository, follows.
 */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const { cases } = JSON.parse(read("./dev-key-cases.json")) as {
  cases: {
    name: string;
    mode: string | null;
    databases: string[];
    redis: string[];
    origins: string[];
    allowed: boolean;
  }[];
};
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

describe("the rule for development keys", () => {
  it.each(cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    expect(
      developmentKeysAllowed({ mode: c.mode ?? undefined, databases: c.databases, redis: c.redis, origins: c.origins }),
    ).toBe(c.allowed);
  });

  it("is the one the document names, in both repositories", () => {
    const doc = read("../../../docs/development-keys.md");
    expect(doc).toContain(`src/dev-keys.ts: ${sha(read("../src/dev-keys.ts"))}`);
    expect(doc).toContain(`test/dev-key-cases.json: ${sha(read("./dev-key-cases.json"))}`);
  });
});
