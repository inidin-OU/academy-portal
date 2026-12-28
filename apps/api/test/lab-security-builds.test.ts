import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { claimImageBuild, finishImageBuild, imageTag, keepImages } from "../src/labs/node-images.js";
import { registerNode, setNodeStatus, type LabNodeRow } from "../src/labs/nodes.js";
import { refreshBases } from "../src/labs/registry.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * Security builds of lab images (ADR 0602; the console's ADR 0028): a node that has the image builds its security
 * build beside the version it runs, without docker's cache, and runs it only once someone chooses it, then built from
 * the cache. An organisation's administrators ask for one of their own image. The console's tables (its migrations
 * 0032, 0038 and 0046) are made here as it makes them.
 */

let ctx: TestContext;
const b64 = (s: string) => Buffer.from(s).toString("base64");
const hashOf = (c: string) => c.repeat(16);
const nodes: LabNodeRow[] = [];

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
      built_at timestamptz, size_mb integer, primary key (node_id, image_id));
    create table if not exists lab_node_image_holds (node_id uuid not null,
      version_id uuid not null references lab_image_versions (id) on delete cascade,
      build_started_at timestamptz not null default now(), build_finished_at timestamptz, build_ok boolean, build_log text,
      built_at timestamptz, size_mb integer, primary key (node_id, version_id));
    create table if not exists lab_security_builds (
      version_id uuid primary key references lab_image_versions (id) on delete cascade,
      image_id uuid not null references lab_images (id) on delete cascade, from_number integer not null,
      bases jsonb not null default '[]', targets jsonb not null default '[]', requested_at timestamptz not null default now(),
      requested_by uuid, requested_in text not null, checked_at timestamptz, packages_at timestamptz, result jsonb,
      check_error text);`);
}, 60_000);
afterAll(async () => {
  for (const n of nodes) await setNodeStatus(ctx.services.sql, n.name, "removed");
  await ctx.services.sql.unsafe(`
    drop table if exists lab_security_builds; drop table if exists lab_node_image_holds; drop table if exists lab_node_images;
    drop table if exists lab_image_versions; drop table if exists lab_images;`);
  await ctx.close();
});

/** A version of an image, by number and hash. */
async function version(imageId: string, number: number, hash: string) {
  const sql = ctx.services.sql;
  const [v] = await sql<{ id: string }[]>`
    insert into lab_image_versions (image_id, number, recipe, recipe_hash, size_bytes)
    values (${imageId}, ${number}, ${sql.json({ files: { Dockerfile: b64("FROM scratch\n") }, smoke: null })}, ${hash}, 14)
    returning id`;
  return v!.id;
}

describe("a platform image's security build", () => {
  it("is built beside the running version without cache, and from the cache once chosen", async () => {
    const sql = ctx.services.sql;
    const { node } = await registerNode(sql, { name: `secb-${randomUUID().slice(0, 8)}`, address: null });
    nodes.push(node);
    const key = `secb-${randomUUID().slice(0, 8)}`;
    const [image] = await sql<
      { id: string }[]
    >`insert into lab_images (key, title) values (${key}, ${key}) returning id`;
    const v1 = await version(image!.id, 1, hashOf("a"));
    await sql`insert into lab_node_images (node_id, image_id, wanted_version, active_version)
      values (${node.id}, ${image!.id}, ${v1}, ${v1})`;
    expect(await claimImageBuild(sql, node, null, true)).toBeUndefined();

    const v2 = await version(image!.id, 2, hashOf("b"));
    await sql`insert into lab_security_builds (version_id, image_id, from_number, requested_in)
      values (${v2}, ${image!.id}, 1, 'console')`;
    // Not to a node that keeps no held versions; to one that does, beside v1 and without cache.
    expect(await claimImageBuild(sql, node, null, false)).toBeUndefined();
    const trial = await claimImageBuild(sql, node, null, true);
    expect(trial).toMatchObject({
      versionId: v2,
      alias: false,
      noCache: true,
      tag: imageTag(null, key, 2, hashOf("b")),
    });
    expect(await finishImageBuild(sql, node, v2, { ok: true, log: "built" })).toBe(true);
    expect(await claimImageBuild(sql, node, null, true)).toBeUndefined();
    const keep = (await keepImages(sql, node, true))!.find((k) => k.id === image!.id);
    expect(keep).toEqual({
      id: image!.id,
      tags: [imageTag(null, key, 1, hashOf("a"))],
      held: [imageTag(null, key, 2, hashOf("b"))],
    });
    // Nothing chosen by itself: the node still runs v1.
    const [row] = await sql<{ wanted: string; active: string }[]>`
      select wanted_version as wanted, active_version as active from lab_node_images where node_id = ${node.id}`;
    expect(row).toEqual({ wanted: v1, active: v1 });

    // Chosen: built from the cache (the image the console checked), and the held row goes once it runs.
    await sql`update lab_node_images set wanted_version = ${v2} where node_id = ${node.id}`;
    await keepImages(sql, node, true);
    const chosen = await claimImageBuild(sql, node, null, true);
    expect(chosen).toMatchObject({ versionId: v2, alias: true });
    expect(chosen?.noCache).toBeUndefined();
    expect(await finishImageBuild(sql, node, v2, { ok: true, log: "built" })).toBe(true);
    await keepImages(sql, node, true);
    expect(
      await sql`select 1 from lab_node_image_holds where node_id = ${node.id} and version_id = ${v2}`,
    ).toHaveLength(0);
  });

  it("chosen on a node that hasn't built it beside, is built without cache", async () => {
    const sql = ctx.services.sql;
    const { node } = await registerNode(sql, { name: `secc-${randomUUID().slice(0, 8)}`, address: null });
    nodes.push(node);
    const key = `secc-${randomUUID().slice(0, 8)}`;
    const [image] = await sql<
      { id: string }[]
    >`insert into lab_images (key, title) values (${key}, ${key}) returning id`;
    const v1 = await version(image!.id, 1, hashOf("c"));
    await sql`insert into lab_security_builds (version_id, image_id, from_number, requested_in)
      values (${v1}, ${image!.id}, 1, 'console')`;
    await sql`insert into lab_node_images (node_id, image_id, wanted_version) values (${node.id}, ${image!.id}, ${v1})`;
    expect(await claimImageBuild(sql, node, null, true)).toMatchObject({ versionId: v1, noCache: true });
  });
});

describe("an organisation's security build", () => {
  const call = (auth: AuthResponse, method: "GET" | "POST", url: string, payload?: object) =>
    ctx.app.inject({ method, url, headers: bearer(auth.token), ...(payload ? { payload } : {}) });

  it("is asked for by its administrators on their own image, with the image's findings as targets", async () => {
    const sql = ctx.services.sql;
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const [tenant] = await sql<{ id: string }[]>`
      update tenants set lab_images_allowed = true where slug = ${owner.slug} returning id`;
    const made = await call(owner, "POST", "/v1/admin/lab-images", {
      key: "tools",
      title: "Tools",
      recipe: { files: [{ path: "Dockerfile", text: "FROM scratch\n" }], smoke: null },
    });
    const id = made.json().id as string;
    await sql`insert into lab_image_findings (tenant_id, image_key, version_number, advisory, package, installed, severity,
        summary, fixed, first_seen_at)
      values (${tenant!.id}, 'tools', 1, 'GHSA-org-1', 'lodash', '4.17.20', 'high', '', '{4.17.21}', now())`;

    expect((await call(trainer, "POST", `/v1/admin/lab-images/${id}/security-build`, {})).statusCode).toBe(403);
    const built = await call(owner, "POST", `/v1/admin/lab-images/${id}/security-build`, {});
    expect(built.statusCode).toBe(201);
    expect(built.json().number).toBe(2);
    const image = built.json().images.find((i: { id: string }) => i.id === id);
    expect(image.securityBuilds).toMatchObject([{ number: 2, fromNumber: 1, bases: [], result: null, nodes: [] }]);
    const [row] = await sql<{ targets: unknown; requestedIn: string }[]>`
      select b.targets, b.requested_in from lab_security_builds b join lab_image_versions v on v.id = b.version_id
      where v.image_id = ${id}`;
    expect(row).toEqual({
      targets: [{ advisory: "GHSA-org-1", package: "lodash", version: "4.17.20", severity: "high" }],
      requestedIn: "portal",
    });
    // A double click makes one version, and another organisation can't ask for this image.
    expect((await call(owner, "POST", `/v1/admin/lab-images/${id}/security-build`, {})).json().error).toBe(
      "lab_security_build_recent",
    );
    const other = await signup(ctx.app);
    await sql`update tenants set lab_images_allowed = true where slug = ${other.slug}`;
    expect((await call(other, "POST", `/v1/admin/lab-images/${id}/security-build`, {})).statusCode).toBe(404);
  });

  it("moves a pinned base to its tag's build now", async () => {
    const digest = (c: string) => `sha256:${c.repeat(64)}`;
    const fetch = async (url: string) => {
      if (url.endsWith("/v2/")) return new Response("", { status: 200 });
      if (url.endsWith("/library/debian/manifests/trixie-slim"))
        return Response.json({ config: { digest: "cfg" } }, { headers: { "docker-content-digest": digest("2") } });
      if (url.endsWith("/blobs/cfg")) return Response.json({ created: "2026-12-09T00:00:00Z" });
      return new Response("", { status: 404 });
    };
    const r = await refreshBases(`FROM debian:trixie-slim@${digest("1")}\n`, fetch);
    expect(r).toEqual({
      dockerfile: `FROM debian:trixie-slim@${digest("2")}\n`,
      bases: [{ from: `debian:trixie-slim@${digest("1")}`, to: `debian:trixie-slim@${digest("2")}` }],
    });
  });
});
