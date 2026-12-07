import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestContext } from "./helpers.js";
import { CODE_CATALOG, currentCatalog, envBase, useCatalog } from "../src/labs/environments/catalog.js";
import {
  catalogOf,
  catalogTemplates,
  forgetCatalog,
  importCatalogTemplates,
  loadCatalog,
} from "../src/labs/environments/catalog-db.js";
import { resolveEnvironment } from "../src/labs/environments/resolve.js";
import type { EnvSpec } from "@academy/contracts";

/**
 * The environments' catalogue in the console's tables (ADR 0493, K4c): the update writes the stock
 * once, the console keeps it, and the system works with what it last read there. The tables are the
 * console's (its migration 0033): made here as it makes them.
 */

let ctx: TestContext;
const spec: EnvSpec = {
  base: "php-8.4",
  blocks: ["mariadb", "composer"],
  resources: "S",
  lifecycle: "session",
  preview: { kind: "web-http" },
  actions: {},
  tests: [],
} as unknown as EnvSpec;

beforeAll(async () => {
  ctx = await createTestApp();
  await ctx.services.sql.unsafe(`
    create table if not exists lab_env_catalog (kind text not null, key text not null, position integer not null default 0,
      data json not null, template_hash text, updated_at timestamptz not null default now(), updated_by uuid,
      archived_at timestamptz, primary key (kind, key));
    create table if not exists lab_env_catalog_templates (kind text not null, key text not null, position integer not null default 0,
      data json not null, hash text not null, seen_at timestamptz not null default now(), primary key (kind, key));
    delete from lab_env_catalog; delete from lab_env_catalog_templates;`);
});
afterAll(async () => {
  await ctx.services.sql.unsafe(
    `drop table if exists lab_env_catalog; drop table if exists lab_env_catalog_templates;`,
  );
  forgetCatalog();
  useCatalog(CODE_CATALOG);
  await ctx.close();
});

describe("the catalogue's entries", () => {
  it("give back the stock as it is, so an environment resolves to the same image", () => {
    const cat = catalogOf(catalogTemplates());
    expect(cat.bases.map((b) => b.key)).toEqual(CODE_CATALOG.bases.map((b) => b.key));
    expect(cat.blocks.map((b) => b.key)).toEqual(CODE_CATALOG.blocks.map((b) => b.key));
    expect(cat.renamed).toEqual(CODE_CATALOG.renamed);
    expect(resolveEnvironment(spec, cat).hash).toBe(resolveEnvironment(spec, CODE_CATALOG).hash);
  });
});

describe("the catalogue in the database", () => {
  it("is written once by the update, then the console's: an update changes only the templates", async () => {
    const sql = ctx.services.sql;
    const first = await importCatalogTemplates(sql);
    expect(first.templates).toBe(catalogTemplates().length);
    expect(first.created).toContain("base:php-8.4");
    expect((await importCatalogTemplates(sql)).created).toEqual([]);
    // Read back as written: the same image as the stock gives (json keeps the entries' order of keys).
    expect(resolveEnvironment(spec, await loadCatalog(sql, true)).hash).toBe(
      resolveEnvironment(spec, CODE_CATALOG).hash,
    );

    // The console changes a block's recipe and archives a base.
    await sql`update lab_env_catalog set data = jsonb_set(data::jsonb, '{recipe}', '{"*": ["RUN echo changed"]}')::json where kind = 'block' and key = 'composer'`;
    await sql`update lab_env_catalog set archived_at = now() where kind = 'base' and key = 'go-1.25'`;
    const cat = await loadCatalog(sql, true);
    expect(currentCatalog()).toBe(cat);
    expect(envBase("go-1.25")).toBeUndefined();
    expect(cat.blocks.find((b) => b.key === "composer")?.recipe["*"]).toEqual(["RUN echo changed"]);
    // A new choice resolves with the console's catalogue: another image.
    expect(resolveEnvironment(spec).hash).not.toBe(resolveEnvironment(spec, CODE_CATALOG).hash);

    // The next update leaves both as they are.
    await importCatalogTemplates(sql);
    const [composer] = await sql<{ data: { recipe: Record<string, string[]> } }[]>`
      select data from lab_env_catalog where kind = 'block' and key = 'composer'`;
    expect(composer!.data.recipe["*"]).toEqual(["RUN echo changed"]);
    expect((await loadCatalog(sql, true)).bases.some((b) => b.key === "go-1.25")).toBe(false);
  });

  it("is the stock while the console wrote no base", async () => {
    const sql = ctx.services.sql;
    await sql`delete from lab_env_catalog where kind = 'base'`;
    expect(await loadCatalog(sql, true)).toBe(CODE_CATALOG);
  });
});
