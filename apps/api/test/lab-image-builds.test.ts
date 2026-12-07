import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestContext } from "./helpers.js";
import type { BaseRecipe } from "../src/labs/recipes.js";
import { claimImageBuild, finishImageBuild, imageTag, importTemplates, keepImages } from "../src/labs/node-images.js";
import { registerNode, setNodeStatus } from "../src/labs/nodes.js";

/**
 * Lab images built on the nodes (ADR 0493): the templates an update reads from the checkout (a key's
 * first image once), a node's build of the version assigned to it, the version it then runs, and
 * which images it keeps. The tables are the console's (its migration 0032): made here as it makes them.
 */

let ctx: TestContext;
const b64 = (s: string) => Buffer.from(s).toString("base64");
const recipe = (key: string, hash: string, dockerfile = `FROM scratch\nLABEL key=${key}\n`): BaseRecipe => ({
  key,
  hash,
  files: { Dockerfile: b64(dockerfile) },
  smoke: key === "relay" ? null : "true",
});

beforeAll(async () => {
  ctx = await createTestApp();
  await ctx.services.sql.unsafe(`
    create table if not exists lab_image_templates (key text primary key, recipe jsonb not null, recipe_hash text not null,
      size_bytes integer not null, seen_at timestamptz not null default now());
    create table if not exists lab_images (id uuid primary key default gen_random_uuid(), tenant_id uuid, key text not null,
      title text not null, template_key text, created_at timestamptz not null default now(), created_by uuid,
      archived_at timestamptz, unique nulls not distinct (tenant_id, key));
    create table if not exists lab_image_versions (id uuid primary key default gen_random_uuid(),
      image_id uuid not null references lab_images (id) on delete cascade, number integer not null, recipe jsonb not null,
      recipe_hash text not null, size_bytes integer not null, from_template_hash text,
      created_at timestamptz not null default now(), created_by uuid, unique (image_id, number));
    create table if not exists lab_node_images (node_id uuid not null,
      image_id uuid not null references lab_images (id) on delete cascade,
      wanted_version uuid references lab_image_versions (id), active_version uuid references lab_image_versions (id),
      assigned_at timestamptz not null default now(), assigned_by uuid, rebuild_requested_at timestamptz,
      build_version uuid, build_started_at timestamptz, build_finished_at timestamptz, build_ok boolean, build_log text,
      built_at timestamptz, size_mb integer, primary key (node_id, image_id));
    create table if not exists lab_image_packages (node_id uuid not null,
      version_id uuid not null references lab_image_versions (id) on delete cascade, items jsonb not null,
      recorded_at timestamptz not null default now(), primary key (node_id, version_id));
    delete from lab_image_packages; delete from lab_node_images; delete from lab_images; delete from lab_image_templates;`);
});
afterAll(async () => {
  await ctx.services.sql.unsafe(`
    drop table if exists lab_image_packages; drop table if exists lab_node_images; drop table if exists lab_image_versions;
    drop table if exists lab_images;
    drop table if exists lab_image_templates;`);
  await ctx.close();
});

describe("the templates from the checkout", () => {
  it("makes a key's first image once, and never touches an image after it", async () => {
    const sql = ctx.services.sql;
    expect(await importTemplates(sql, [recipe("python", "a".repeat(16)), recipe("relay", "b".repeat(16))])).toEqual({
      templates: 2,
      created: ["python", "relay"],
    });
    // A newer template, a key gone from the checkout: the template follows, the image stays as it was.
    expect(await importTemplates(sql, [recipe("python", "c".repeat(16), "FROM scratch\n")])).toEqual({
      templates: 1,
      created: [],
    });
    expect(await sql`select key, recipe_hash from lab_image_templates`).toEqual([
      { key: "python", recipeHash: "c".repeat(16) },
    ]);
    const versions = await sql<{ key: string; number: number; recipeHash: string }[]>`
      select i.key, v.number, v.recipe_hash from lab_image_versions v join lab_images i on i.id = v.image_id order by i.key`;
    expect(versions).toEqual([
      { key: "python", number: 1, recipeHash: "a".repeat(16) },
      { key: "relay", number: 1, recipeHash: "b".repeat(16) },
    ]);
  });
});

describe("a node's builds", () => {
  let node: { id: string; name: string; status: string };
  let imageId = "";
  let v1 = "";
  let v2 = "";
  beforeAll(async () => {
    const sql = ctx.services.sql;
    ({ node } = await registerNode(sql, { name: `images-${randomUUID().slice(0, 8)}`, address: null }));
    const [image] = await sql<{ id: string }[]>`select id from lab_images where key = 'python' and tenant_id is null`;
    imageId = image!.id;
    const [one] = await sql<
      { id: string }[]
    >`select id from lab_image_versions where image_id = ${imageId} and number = 1`;
    v1 = one!.id;
    const [two] = await sql<{ id: string }[]>`
      insert into lab_image_versions (image_id, number, recipe, recipe_hash, size_bytes)
      values (${imageId}, 2, ${sql.json({ files: { Dockerfile: b64("FROM scratch\n") }, smoke: "true" })}, ${"d".repeat(16)}, 14)
      returning id`;
    v2 = two!.id;
  });
  afterAll(async () => {
    await setNodeStatus(ctx.services.sql, node.name, "removed");
  });

  it("hands the version assigned to the node once, and runs it after a good answer", async () => {
    const sql = ctx.services.sql;
    expect(await claimImageBuild(sql, node, null)).toBeUndefined();
    await sql`insert into lab_node_images (node_id, image_id, wanted_version) values (${node.id}, ${imageId}, ${v1})`;
    const job = await claimImageBuild(sql, node, "http://proxy.internal:3128");
    expect(job).toMatchObject({
      imageId,
      versionId: v1,
      key: "python",
      hash: "a".repeat(16),
      smoke: "true",
      tag: `academy-img/platform/python:v1-${"a".repeat(16)}`,
      alias: true,
      proxy: "http://proxy.internal:3128",
    });
    // Taken: not again while it builds.
    expect(await claimImageBuild(sql, node, null)).toBeUndefined();
    expect(await finishImageBuild(sql, node, v1, { ok: true, log: "built", sizeMb: 120 })).toBe(true);
    expect(await finishImageBuild(sql, node, v1, { ok: true, log: "again" })).toBe(false);
    const [row] = await sql`select active_version, size_mb from lab_node_images where node_id = ${node.id}`;
    expect(row).toEqual({ activeVersion: v1, sizeMb: 120 });
    expect(await claimImageBuild(sql, node, null)).toBeUndefined();
    expect(await keepImages(sql, node)).toEqual([{ id: imageId, tags: [imageTag(null, "python", 1, "a".repeat(16))] }]);
  });

  it("keeps the running version while a new one builds, and through its failure, until asked again", async () => {
    const sql = ctx.services.sql;
    await sql`update lab_node_images set wanted_version = ${v2} where node_id = ${node.id}`;
    expect((await claimImageBuild(sql, node, null))?.versionId).toBe(v2);
    expect((await keepImages(sql, node))![0]!.tags.sort()).toEqual(
      [imageTag(null, "python", 1, "a".repeat(16)), imageTag(null, "python", 2, "d".repeat(16))].sort(),
    );
    const debian = { ecosystem: "Debian" as const, name: "openssl", version: "3.5.1-1" };
    expect(await finishImageBuild(sql, node, v2, { ok: false, log: "the smoke test failed", packages: [debian] })).toBe(
      true,
    );
    // A failed build's packages are not kept: the node doesn't run that image.
    expect(await sql`select 1 from lab_image_packages where version_id = ${v2}`).toHaveLength(0);
    const [row] = await sql`select active_version, build_ok, build_log from lab_node_images where node_id = ${node.id}`;
    expect(row).toEqual({ activeVersion: v1, buildOk: false, buildLog: "the smoke test failed" });
    // A failed build isn't tried again by itself; asked again, it is.
    expect(await claimImageBuild(sql, node, null)).toBeUndefined();
    await sql`update lab_node_images set rebuild_requested_at = now() where node_id = ${node.id}`;
    expect((await claimImageBuild(sql, node, null))?.versionId).toBe(v2);
    const pypi = { ecosystem: "PyPI" as const, name: "requests", version: "2.32.5" };
    expect(await finishImageBuild(sql, node, v2, { ok: true, log: "built", packages: [debian, pypi] })).toBe(true);
    expect(await keepImages(sql, node)).toEqual([{ id: imageId, tags: [imageTag(null, "python", 2, "d".repeat(16))] }]);
    // The packages of the built image, for the console's inventory (its ADR 0012).
    const [kept] = await sql`select items from lab_image_packages where node_id = ${node.id} and version_id = ${v2}`;
    expect(kept!.items).toEqual([
      { kind: "package", ...debian },
      { kind: "package", ...pypi },
    ]);
  });

  it("never builds a running version anew by itself (ADR 0517), and lets an image go when the console does", async () => {
    const sql = ctx.services.sql;
    await sql`update lab_node_images set built_at = now() - interval '400 days' where node_id = ${node.id}`;
    expect(await claimImageBuild(sql, node, null)).toBeUndefined();
    // A draining node takes nothing new.
    await sql`update lab_node_images set rebuild_requested_at = now() where node_id = ${node.id}`;
    expect(await claimImageBuild(sql, { ...node, status: "draining" }, null)).toBeUndefined();
    await sql`update lab_node_images set wanted_version = null where node_id = ${node.id}`;
    expect(await keepImages(sql, node)).toEqual([]);
    expect(await sql`select 1 from lab_node_images where node_id = ${node.id}`).toHaveLength(0);
  });
});

describe("the update's program (lab-templates-cli), as the update runs it", () => {
  // Its own process against the database, with this checkout's infra/lab-images/: what the update does
  // after the migrations. The environments' catalogue (the console's migration 0033) isn't made here,
  // so it ends with 1 after the images.
  const cli = () =>
    spawnSync(process.execPath, ["--import", "tsx", "src/labs/lab-templates-cli.ts"], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      encoding: "utf8",
      // This file's database: its worker's where several run side by side (test/worker-setup.ts sets DATABASE_URL).
      env: { ...process.env },
      timeout: 60_000,
    });

  it("writes the checkout's templates and makes each key's first image, once", async () => {
    const sql = ctx.services.sql;
    await sql.unsafe(`delete from lab_node_images; delete from lab_images; delete from lab_image_templates;`);
    const keys = readdirSync(fileURLToPath(new URL("../../../infra/lab-images/", import.meta.url)), {
      withFileTypes: true,
    })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
    expect(keys).toContain("python");
    const first = cli();
    expect(first.stderr).toContain(
      `lab templates: ${keys.length} from this checkout; first images made: ${keys.join(", ")}`,
    );
    expect(first.stderr).not.toContain("left out");
    const templates = await sql<{ key: string; recipe: { files: Record<string, string> }; recipeHash: string }[]>`
      select key, recipe, recipe_hash from lab_image_templates order by key`;
    expect(templates.map((t) => t.key)).toEqual(keys);
    for (const t of templates) {
      expect(typeof t.recipe, t.key).toBe("object");
      expect(Buffer.from(t.recipe.files.Dockerfile!, "base64").toString("utf8"), t.key).toMatch(/^FROM |\nFROM /);
    }
    const images = await sql<{ key: string; number: number; same: boolean }[]>`
      select i.key, v.number, v.recipe_hash = t.recipe_hash as same
      from lab_images i join lab_image_versions v on v.image_id = i.id join lab_image_templates t on t.key = i.template_key
      where i.tenant_id is null order by i.key`;
    expect(images).toEqual(keys.map((key) => ({ key, number: 1, same: true })));
    // The next update: the templates again, no image made twice.
    const again = cli();
    expect(again.stderr).toContain(`lab templates: ${keys.length} from this checkout`);
    expect(again.stderr).not.toContain("first images made");
    expect(await sql`select 1 from lab_image_versions`).toHaveLength(keys.length);
  }, 120_000);
});
