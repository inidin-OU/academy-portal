import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { copyTemplate, templateName, templatesOn } from "./schema-template.js";

// The shared local schema (schema-template.ts): one name per set of migrations and seed, nothing else.
describe("test schema templates", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "schema-template-"));
    await writeFile(join(dir, "0001_init.sql"), "create table a (id int);");
    await writeFile(join(dir, "notes.md"), "not a migration");
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it("names a template by the migrations and the seed", async () => {
    const name = await templateName(dir, "seed");
    expect(name).toMatch(/^academy_schema_[0-9a-f]{16}$/);
    expect(await templateName(dir, "seed")).toBe(name);
    expect(await templateName(dir, "other seed")).not.toBe(name);
    await writeFile(join(dir, "notes.md"), "still not a migration");
    expect(await templateName(dir, "seed")).toBe(name);
    await writeFile(join(dir, "0002_more.sql"), "create table b (id int);");
    const more = await templateName(dir, "seed");
    expect(more).not.toBe(name);
    await writeFile(join(dir, "0002_more.sql"), "create table b (id bigint);");
    expect(await templateName(dir, "seed")).not.toBe(more);
  });

  it("is only on when the local test script asks for it", () => {
    expect(templatesOn({})).toBe(false);
    expect(templatesOn({ ACADEMY_TEST_SCHEMA_TEMPLATE: "1" })).toBe(true);
  });

  it("copies nothing when there is no such template", async () => {
    const url = process.env.TEST_DATABASE_URL ?? "postgres://academy:academy@localhost:5432/academy_test";
    const scratch = new URL(url);
    scratch.pathname = "/academy_schema_template_probe_test";
    expect(await copyTemplate(scratch.toString(), "academy_schema_0000000000000000")).toBe(false);
  });
});
