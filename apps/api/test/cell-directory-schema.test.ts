import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The cells' four directory tables are made by the API at every start (src/cells/*.ts, on the
 * database its control plane lives on) and by migration 0497 in the cell's own. The two are the same
 * statements: a column added to the code and not to the migration (or the other way round) fails here.
 */

const read = (path: string) =>
  readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), "utf8").replace(/\r\n/g, "\n");

/** `create table if not exists <name> (<columns>)` as written, per table, without whitespace and comments. */
const tablesIn = (text: string) =>
  new Map(
    [...text.replace(/--[^\n]*/g, "").matchAll(/create table if not exists (\w+)\s*\(([\s\S]*?)\)\s*(?:`|;)/g)].map(
      (m) => [
        m[1]!,
        m[2]!
          .replace(/\s+/g, " ")
          .replace(/ ?, ?/g, ",")
          .replace(/ ?\( ?/g, "(")
          .replace(/ ?\) ?/g, ")")
          .trim(),
      ],
    ),
  );

describe("the cells' directory tables", () => {
  const code = new Map<string, string>();
  for (const file of ["directory", "domains", "identities", "portals"])
    for (const [name, columns] of tablesIn(read(`src/cells/${file}.ts`))) code.set(name, columns);
  const migration = tablesIn(read("migrations/0497_cell_directory_tables.sql"));

  it("are the four the API makes", () => {
    expect([...code.keys()].sort()).toEqual([
      "identity_directory",
      "portal_domain_directory",
      "sso_domain_directory",
      "tenant_directory",
    ]);
  });

  it("are made by the migration with the same columns, keys and defaults as the code", () => {
    expect([...migration.keys()].sort()).toEqual([...code.keys()].sort());
    for (const [name, columns] of code) expect(migration.get(name), name).toBe(columns);
  });

  it("come in a migration that may go out at any time", () => {
    const text = read("migrations/0497_cell_directory_tables.sql");
    expect(text.split("\n")[0]).toMatch(/^-- deploy: expand/);
    expect(text).not.toMatch(/\b(drop|delete|truncate|alter)\b/i);
  });
});
