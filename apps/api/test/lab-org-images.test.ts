import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { claimImageBuild } from "../src/labs/node-images.js";
import { registerNode, setNodeStatus } from "../src/labs/nodes.js";

/**
 * An organisation's own lab images (ADR 0493 K5): only where the platform allowed them, made by the
 * organisation's administrators from a platform image or a Dockerfile, and chosen only for the
 * organisation's own lab nodes; a node of the shared pool never gets one. The image tables are the
 * console's (its migration 0032): made here as it makes them.
 */

let ctx: TestContext;
const b64 = (s: string) => Buffer.from(s).toString("base64");
const removed: string[] = [];

beforeAll(async () => {
  ctx = await createTestApp();
  await ctx.services.sql.unsafe(`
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
      built_at timestamptz, size_mb integer, primary key (node_id, image_id));`);
}, 60_000);
afterAll(async () => {
  for (const name of removed) await setNodeStatus(ctx.services.sql, name, "removed");
  await ctx.services.sql.unsafe(`
    drop table if exists lab_node_images; drop table if exists lab_image_versions; drop table if exists lab_images;`);
  await ctx.close();
});

const call = (auth: AuthResponse, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(auth.token), ...(payload ? { payload } : {}) });

describe("an organisation's own lab images", () => {
  it("are there only once the platform allows them, for the organisation's administrators", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    expect((await call(owner, "GET", "/v1/admin/lab-images")).json()).toEqual({ allowed: false });
    expect((await call(owner, "POST", "/v1/admin/lab-images", { key: "x", title: "x" })).json().error).toBe(
      "lab_images_off",
    );
    await ctx.services.sql`update tenants set lab_images_allowed = true where slug = ${owner.slug}`;
    expect((await call(trainer, "GET", "/v1/admin/lab-images")).statusCode).toBe(403);
    expect((await call(owner, "GET", "/v1/admin/lab-images")).json()).toMatchObject({ allowed: true, images: [] });
  });

  it("are made from a platform image or a Dockerfile, and go only on the organisation's own nodes", async () => {
    const sql = ctx.services.sql;
    const owner = await signup(ctx.app);
    const [tenant] = await sql<{ id: string }[]>`
      update tenants set lab_images_allowed = true where slug = ${owner.slug} returning id`;
    // A platform image, as the console keeps it.
    const [platform] = await sql<{ id: string }[]>`
      insert into lab_images (tenant_id, key, title) values (null, ${`py-${randomBytes(3).toString("hex")}`}, 'Python')
      returning id`;
    await sql`insert into lab_image_versions (image_id, number, recipe, recipe_hash, size_bytes)
      values (${platform!.id}, 1, ${sql.json({ files: { Dockerfile: b64("FROM python:3.12\n") }, smoke: "python3 -V" })},
        ${"a".repeat(16)}, 18)`;
    const own = (await registerNode(sql, { name: `own-${randomBytes(3).toString("hex")}`, tenantId: tenant!.id })).node;
    const shared = (await registerNode(sql, { name: `shared-${randomBytes(3).toString("hex")}` })).node;
    removed.push(own.name, shared.name);

    const copied = await call(owner, "POST", "/v1/admin/lab-images", {
      key: "python-data",
      title: "Python with data",
      copyOf: platform!.id,
    });
    expect(copied.statusCode).toBe(201);
    const id = copied.json().id as string;
    expect(copied.json().platform.some((p: { id: string }) => p.id === platform!.id)).toBe(true);
    expect(copied.json().nodes.map((n: { id: string }) => n.id)).toEqual([own.id]);
    const v1 = (await call(owner, "GET", `/v1/admin/lab-images/${id}/versions/1`)).json();
    expect(v1).toMatchObject({ smoke: "python3 -V", files: [{ path: "Dockerfile", text: "FROM python:3.12\n" }] });
    const two = await call(owner, "POST", `/v1/admin/lab-images/${id}/versions`, {
      files: [...v1.files, { path: "requirements.txt", text: "pandas\n" }],
      smoke: "python3 -c 'import pandas'",
    });
    expect(two.json().number).toBe(2);
    expect(
      (
        await call(owner, "POST", "/v1/admin/lab-images", {
          key: "own",
          title: "Own",
          recipe: { files: [{ path: "a", text: "" }] },
        })
      ).json().error,
    ).toBe("lab_image_no_dockerfile");

    // Only on its own node: the shared pool's isn't the organisation's.
    expect(
      (await call(owner, "PUT", `/v1/admin/lab-images/${id}/nodes/${shared.id}`, { version: 2 })).json().error,
    ).toBe("lab_node_not_own");
    const put = await call(owner, "PUT", `/v1/admin/lab-images/${id}/nodes/${own.id}`, { version: 2 });
    expect(put.json().images.find((i: { id: string }) => i.id === id).nodes).toMatchObject([
      { nodeId: own.id, wanted: 2, state: "waiting" },
    ]);
    // The node builds it under the organisation's name, never as the platform's short name.
    const job = await claimImageBuild(sql, own, null);
    expect(job).toMatchObject({
      key: "python-data",
      alias: false,
      tag: expect.stringContaining(`academy-img/${tenant!.id}/python-data:v2-`),
    });

    // Another organisation sees none of it.
    const other = await signup(ctx.app);
    await sql`update tenants set lab_images_allowed = true where slug = ${other.slug}`;
    expect((await call(other, "GET", `/v1/admin/lab-images/${id}/versions/1`)).statusCode).toBe(404);
    expect((await call(other, "PUT", `/v1/admin/lab-images/${id}/nodes/${own.id}`, { version: 1 })).statusCode).toBe(
      404,
    );

    // Archived only once it is on no node.
    expect((await call(owner, "POST", `/v1/admin/lab-images/${id}/archive`, { archived: true })).json().error).toBe(
      "lab_image_in_use",
    );
    await call(owner, "PUT", `/v1/admin/lab-images/${id}/nodes/${own.id}`, { version: null });
    expect((await call(owner, "POST", `/v1/admin/lab-images/${id}/archive`, { archived: true })).statusCode).toBe(200);
  });
});
