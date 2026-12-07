import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain JavaScript in the repository's scripts folder, without type declarations
import { effectiveClass, problems, readMigrations } from "../../../scripts/release/migration-classes.mjs";

/**
 * The migration classes of ADR 0427: every new migration says whether the running code survives it
 * (expand) or not (contract). The release artifacts of that ADR went with ADR 0444.
 */

const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (p: string) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
const config = JSON.parse(read("deploy/release.json")) as {
  repo: string;
  migrations: { dir: string; classesFrom: number; schema: string };
};
type Migration = { file: string; number: number; deployClass: string | null; backupBefore: string[] };

function folder(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "academy-migrations-"));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body);
  return dir;
}

describe("migration classes", () => {
  it("every migration from classesFrom on says expand or contract", () => {
    const list = readMigrations(join(root, config.migrations.dir)) as Migration[];
    expect(list.length).toBeGreaterThan(400);
    expect(problems(list, config.migrations.classesFrom)).toEqual([]);
  });

  it("finds a missing, an unknown and a wrong class", () => {
    const dir = folder({
      "0001_old.sql": "create table a (id int);\n",
      "0002_new.sql": "-- A new table.\ncreate table b (id int);\n",
      "0003_typo.sql": "-- deploy: expnad\nalter table a add column x int;\n",
      "0004_drops.sql": "-- backup before: a\n-- deploy: expand\ndrop table a;\n",
      "0005_good.sql": "-- Adds a column.\n-- deploy: expand\nalter table b add column y int;\n",
      "0006_contract.sql": "-- deploy: contract\r\nalter table b drop column y;\r\n",
    });
    const list = readMigrations(dir) as Migration[];
    expect(list.map((m) => m.deployClass)).toEqual([null, null, "expnad", "expand", "expand", "contract"]);
    const found = problems(list, 2) as string[];
    expect(found).toHaveLength(3);
    expect(found[0]).toContain("0002_new.sql: says neither");
    expect(found[1]).toContain("0003_typo.sql");
    expect(found[2]).toContain("0004_drops.sql: deletes data");
    // Before classesFrom a migration needs no class; one that deletes data counts as contract.
    expect(problems(list.slice(0, 1), 2)).toEqual([]);
    expect(effectiveClass({ file: "x", number: 1, deployClass: null, backupBefore: ["a"] })).toBe("contract");
    expect(effectiveClass({ file: "x", number: 1, deployClass: null, backupBefore: [] })).toBe("unclassified");
  });
});

describe("deploy/release.json", () => {
  it("names the repository and its migrations, and no artifacts any more", () => {
    expect(config.repo).toBe("portal");
    expect(config.migrations.schema).toBe("public");
    expect(existsSync(join(root, config.migrations.dir))).toBe(true);
    expect(Object.keys(config).sort()).toEqual(["migrations", "repo"]);
  });
});

describe("CI", () => {
  it("checks the classes on every pull request, in the maintainers' CI and on GitHub", () => {
    for (const workflow of [".gitea/workflows/ci.yml", ".github/workflows/ci.yml"])
      expect(read(workflow), workflow).toContain("node scripts/release/migration-classes.mjs --check");
  });
});
