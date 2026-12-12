// Guard (ADR 0615): "still referenced" is read through isForeignKeyViolation, which knows PostgreSQL 18's 23001.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { createSql } from "../src/db/client.js";
import { isForeignKeyViolation } from "../src/db/pg-errors.js";

const SRC = join(import.meta.dirname, "..", "src");

/** Every .ts file under src/. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return path.endsWith(".ts") ? [path] : [];
  });
}

describe("foreign key violations", () => {
  it("counts PostgreSQL 18's restrict_violation (23001) with foreign_key_violation (23503)", () => {
    expect(isForeignKeyViolation({ code: "23503" })).toBe(true);
    expect(isForeignKeyViolation({ code: "23001" })).toBe(true);
    expect(isForeignKeyViolation({ code: "23505" })).toBe(false);
    expect(isForeignKeyViolation(null)).toBe(false);
    expect(isForeignKeyViolation(new Error("x"))).toBe(false);
  });

  it("is the only place in src/ that names 23503 or 23001", () => {
    const own = join(SRC, "db", "pg-errors.ts");
    const bare = sources(SRC)
      .filter((f) => f !== own && /["'`]230(?:503|01)["'`]/.test(readFileSync(f, "utf8")))
      .map((f) => relative(SRC, f));
    expect(bare, "use isForeignKeyViolation from src/db/pg-errors.ts").toEqual([]);
  });

  it("answers a restrict violation at a real PostgreSQL as still referenced", async () => {
    // Runs against the tests' server, PostgreSQL 18 in CI: the code depends on its major version.
    const sql = createSql(process.env.DATABASE_URL!, { max: 1 });
    try {
      const err = await sql
        .begin(async (tx) => {
          await tx`create temporary table pg18_parent (id int primary key) on commit drop`;
          await tx`create temporary table pg18_child (p int references pg18_parent (id) on delete restrict) on commit drop`;
          await tx`insert into pg18_parent values (1)`;
          await tx`insert into pg18_child values (1)`;
          await tx`delete from pg18_parent`;
        })
        .catch((e: unknown) => e);
      expect(isForeignKeyViolation(err)).toBe(true);
    } finally {
      await sql.end();
    }
  });
});
