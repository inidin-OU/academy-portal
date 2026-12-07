import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EnvSpec } from "@academy/contracts";
import { personalAcademy } from "../src/commons/academy.js";
import { withTenant } from "../src/db/client.js";
import { environmentImagesInUse, refreshEnvironments } from "../src/labs/environments/bases.js";
import { coursesBehind, moveCourses, moveProjectIfDue } from "../src/labs/environments/moves.js";
import { resolveEnvironment } from "../src/labs/environments/resolve.js";
import { addEnvironmentVersion, createEnvironment } from "../src/labs/environments/store.js";
import { recordAccountNotification } from "../src/modules/notifications/notify.js";
import { claimImageBuild, finishImageBuild, imageTag, keepImages } from "../src/labs/node-images.js";
import { claimBuild, registerNode, setNodeStatus, type LabNodeRow } from "../src/labs/nodes.js";
import { bearer, companionHomeOf, createTestApp, platformAccountSession, signup, type TestContext } from "./helpers.js";

/**
 * Courses keep their lab image version (ADR 0517): an environment's image names its base versions, a new
 * base that a node runs gives every environment a new version, nodes keep and build the older versions
 * running courses hold, and courses move only when they hold their version no longer or on purpose. The
 * console's tables (its migrations 0032 and 0038) are made here as it makes them.
 */

let ctx: TestContext;
const b64 = (s: string) => Buffer.from(s).toString("base64");
const spec = (input: Record<string, unknown>) => EnvSpec.parse({ preview: { kind: "none" }, ...input });
const hashOf = (c: string) => c.repeat(16);
/** Where a platform account's notifications are kept (ADR 0536). */
const academy = () => personalAcademy(ctx.services.sql, ctx.config.cell);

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
    delete from lab_node_image_holds; delete from lab_node_images; delete from lab_images;`);
});
afterAll(async () => {
  await ctx.services.sql.unsafe(`
    drop table if exists lab_node_image_holds; drop table if exists lab_node_images; drop table if exists lab_image_versions;
    drop table if exists lab_images;`);
  await ctx.close();
});

describe("an environment's image on fixed base versions", () => {
  it("names the base and the relay by their versions, and so differs from the one on :latest", () => {
    const choice = spec({ base: "python-3.12" });
    const loose = resolveEnvironment(choice);
    const bases = new Map([
      ["python", imageTag(null, "python", 3, hashOf("a"))],
      ["relay", imageTag(null, "relay", 1, hashOf("b"))],
    ]);
    const fixed = resolveEnvironment(choice, undefined, bases);
    expect(loose.dockerfile.split("\n")[0]).toBe("FROM academy-lab/python:latest");
    expect(fixed.dockerfile.split("\n")[0]).toBe(`FROM academy-img/platform/python:v3-${hashOf("a")}`);
    expect(fixed.dockerfile).toContain(`COPY --from=academy-img/platform/relay:v1-${hashOf("b")} /relay`);
    expect(fixed.hash).not.toBe(loose.hash);
    // A key without a version stays on :latest.
    expect(resolveEnvironment(choice, undefined, new Map([["go", "x"]])).hash).toBe(loose.hash);
  });
});

describe("courses on their versions, nodes holding them", () => {
  let nodeA: LabNodeRow;
  let nodeB: LabNodeRow;
  let python = "";
  let relay = "";
  let py1 = "";
  let py2 = "";
  let relay1 = "";
  let envId = "";
  let tenantId = "";
  let userId = "";

  const version = async (imageId: string, number: number, hash: string) => {
    const [v] = await ctx.services.sql<{ id: string }[]>`
      insert into lab_image_versions (image_id, number, recipe, recipe_hash, size_bytes)
      values (${imageId}, ${number}, ${ctx.services.sql.json({ files: { Dockerfile: b64("FROM scratch\n") }, smoke: null })},
        ${hash}, 14)
      returning id`;
    return v!.id;
  };
  const runs = (node: LabNodeRow, imageId: string, versionId: string) => ctx.services.sql`
    insert into lab_node_images (node_id, image_id, wanted_version, active_version, build_ok, built_at)
    values (${node.id}, ${imageId}, ${versionId}, ${versionId}, true, now())
    on conflict (node_id, image_id) do update set wanted_version = excluded.wanted_version, active_version = excluded.active_version`;
  const versionsOf = (id: string) =>
    ctx.services.sql<{ id: string; version: number; hash: string }[]>`
      select id, version, hash from lab_environment_versions where environment_id = ${id} order by version`;
  const ready = (hash: string) =>
    ctx.services.sql`update lab_environment_images set status = 'ready' where hash = ${hash}`;

  beforeAll(async () => {
    const sql = ctx.services.sql;
    const register = async () => {
      const { node } = await registerNode(sql, { name: `holds-${randomUUID().slice(0, 8)}`, address: null });
      const [row] = await sql<
        LabNodeRow[]
      >`update lab_nodes set languages = '{python}' where id = ${node.id} returning *`;
      return row!;
    };
    nodeA = await register();
    nodeB = await register();
    const [p] = await sql<
      { id: string }[]
    >`insert into lab_images (key, title) values ('python', 'Python') returning id`;
    const [r] = await sql<{ id: string }[]>`insert into lab_images (key, title) values ('relay', 'Relay') returning id`;
    python = p!.id;
    relay = r!.id;
    py1 = await version(python, 1, hashOf("a"));
    relay1 = await version(relay, 1, hashOf("b"));
    await runs(nodeA, python, py1);
    await runs(nodeA, relay, relay1);
    const auth = await signup(ctx.app);
    tenantId = auth.user.tenantId;
    userId = auth.user.id;
  });
  afterAll(async () => {
    for (const n of [nodeA, nodeB]) await setNodeStatus(ctx.services.sql, n.name, "removed");
  });

  it("builds a new environment on the versions the nodes run, and notes them", async () => {
    const sql = ctx.services.sql;
    envId = await createEnvironment(
      sql,
      {
        tenantId: null,
        key: `holds-${randomUUID().slice(0, 8)}`,
        title: "Holds",
        description: "",
        template: false,
        spec: spec({ base: "python-3.12" }),
      },
      null,
    );
    const [v1] = await versionsOf(envId);
    const [image] = await sql<{ dockerfile: string; bases: string[] }[]>`
      select dockerfile, bases from lab_environment_images where hash = ${v1!.hash}`;
    expect(image!.dockerfile.split("\n")[0]).toBe(`FROM ${imageTag(null, "python", 1, hashOf("a"))}`);
    expect([...image!.bases].sort()).toEqual([py1, relay1].sort());
  });

  it("gives every environment a new version once a node runs a new base, and a project keeps the one it took", async () => {
    const sql = ctx.services.sql;
    const [v1] = await versionsOf(envId);
    await ready(v1!.hash);
    const [project] = await sql<{ id: string }[]>`
      insert into lab_projects (tenant_id, owner_id, title, language, environment_version_id)
      values (${tenantId}, ${userId}, 'My own', 'python', ${v1!.id}) returning id`;
    // Nothing new for it: the same bases, the same image (other files' environments may move onto these bases).
    await refreshEnvironments(sql, addEnvironmentVersion);
    expect(await versionsOf(envId)).toHaveLength(1);
    py2 = await version(python, 2, hashOf("c"));
    await sql`update lab_node_images set wanted_version = ${py2} where node_id = ${nodeA.id} and image_id = ${python}`;
    expect((await claimImageBuild(sql, nodeA, null, true))?.versionId).toBe(py2);
    expect(await finishImageBuild(sql, nodeA, py2, { ok: true, log: "built" })).toBe(true);
    const refreshed = await refreshEnvironments(sql, addEnvironmentVersion);
    expect(refreshed.created).toBeGreaterThanOrEqual(1);
    const versions = await versionsOf(envId);
    expect(versions.map((v) => v.version)).toEqual([1, 2]);
    const [image2] = await sql<{ dockerfile: string }[]>`
      select dockerfile from lab_environment_images where hash = ${versions[1]!.hash}`;
    expect(image2!.dockerfile.split("\n")[0]).toBe(`FROM ${imageTag(null, "python", 2, hashOf("c"))}`);
    const [still] = await sql`select environment_version_id from lab_projects where id = ${project!.id}`;
    expect(still!.environmentVersionId).toBe(v1!.id);
    // Both images are in use: the project's and the newest.
    expect(await environmentImagesInUse(sql)).toEqual(expect.arrayContaining([v1!.hash, versions[1]!.hash]));
  });

  it("has a node hold the older base the project builds on, and build it where it lacks it", async () => {
    const sql = ctx.services.sql;
    // A node that doesn't hold (an older agent) is never handed a held version.
    expect(await claimImageBuild(sql, nodeA, null, false)).toBeUndefined();
    const held = await claimImageBuild(sql, nodeA, null, true);
    expect(held).toMatchObject({ versionId: py1, tag: imageTag(null, "python", 1, hashOf("a")), alias: false });
    expect(await claimImageBuild(sql, nodeA, null, true)).toBeUndefined();
    expect(await finishImageBuild(sql, nodeA, py1, { ok: true, log: "held", sizeMb: 90 })).toBe(true);
    const keep = await keepImages(sql, nodeA, true);
    expect(keep!.find((k) => k.id === python)).toEqual({
      id: python,
      tags: [imageTag(null, "python", 2, hashOf("c"))],
      held: [imageTag(null, "python", 1, hashOf("a"))],
    });
    // Told without holds (an older agent), only the version it runs.
    expect((await keepImages(sql, nodeA))!.find((k) => k.id === python)).toEqual({
      id: python,
      tags: [imageTag(null, "python", 2, hashOf("c"))],
    });
    // A node added now runs the new base and builds the older one too.
    await runs(nodeB, python, py2);
    await runs(nodeB, relay, relay1);
    expect((await claimImageBuild(sql, nodeB, null, true))?.versionId).toBe(py1);
  });

  it("hands an environment image only to a node that has its bases", async () => {
    const sql = ctx.services.sql;
    const [v1] = await versionsOf(envId);
    // Node B hasn't built the older base yet: of this environment it can build the newest only.
    const takenB: string[] = [];
    for (let b = await claimBuild(sql, nodeB, true); b; b = await claimBuild(sql, nodeB, true)) takenB.push(b.hash);
    expect(takenB).not.toContain(v1!.hash);
    expect(await finishImageBuild(sql, nodeB, py1, { ok: true, log: "held" })).toBe(true);
    expect((await claimBuild(sql, nodeB, true))?.hash).toBe(v1!.hash);
    // An older agent (no holds) gets no image on versioned bases.
    const takenOld: string[] = [];
    const old = { ...nodeA, id: nodeA.id };
    for (let b = await claimBuild(sql, old, false); b; b = await claimBuild(sql, old, false)) takenOld.push(b.hash);
    expect(takenOld).not.toContain(v1!.hash);
  });

  it("moves a project without a task after 90 days to the newest built, tells its owner, and lets the older base go", async () => {
    const sql = ctx.services.sql;
    const versions = await versionsOf(envId);
    await ready(versions[1]!.hash);
    const [project] = await sql<{ id: string }[]>`
      select id from lab_projects where environment_version_id = ${versions[0]!.id} and owner_id = ${userId}`;
    // Within its 90 days it stays.
    expect(await withTenant(sql, { tenantId, userId }, (tx) => moveProjectIfDue(tx, project!.id, academy))).toBeNull();
    await sql`update lab_projects set environment_pinned_at = now() - interval '91 days' where id = ${project!.id}`;
    expect(await withTenant(sql, { tenantId, userId }, (tx) => moveProjectIfDue(tx, project!.id, academy))).toEqual({
      versionId: versions[1]!.id,
    });
    const [note] =
      await sql`select kind, data from notifications where user_id = ${userId} order by created_at desc limit 1`;
    expect(note).toMatchObject({
      kind: "lab_environment_moved",
      data: { verdict: null, title: "My own", path: `/lab/${project!.id}` },
    });
    // Nothing holds the older version now: the nodes let it go.
    expect(await environmentImagesInUse(sql)).not.toContain(versions[0]!.hash);
    const keep = await keepImages(sql, nodeA, true);
    expect(keep!.find((k) => k.id === python)?.held).toBeUndefined();
    expect(await sql`select 1 from lab_node_image_holds where node_id = ${nodeA.id}`).toHaveLength(0);
  });

  it("tells a platform account of its own project moved, in its own notifications (ADR 0536)", async () => {
    const sql = ctx.services.sql;
    const versions = await versionsOf(envId);
    const learner = await platformAccountSession(ctx);
    const accountId = learner.user.id;
    // Before anything was recorded for it, the account's session reads no entries (and makes no record).
    const none = await ctx.app.inject({ method: "GET", url: "/v1/notifications", headers: bearer(learner.token) });
    expect(none.json()).toEqual({ notifications: [], unread: 0 });
    const [due] = await sql<{ id: string }[]>`
      insert into lab_projects (account_id, title, language, environment_version_id, environment_pinned_at)
      values (${accountId}, 'Mine alone', 'python', ${versions[0]!.id}, now() - interval '91 days') returning id`;
    // At its next session (an account's projects are apart from every organisation: no tenant context).
    expect(await sql.begin((tx) => moveProjectIfDue(tx, due!.id, academy))).toEqual({ versionId: versions[1]!.id });
    const home = await companionHomeOf(ctx, learner);
    const [note] = await sql`
      select kind, data from notifications where user_id = ${home.userId} and tenant_id = ${home.tenantId}`;
    expect(note).toMatchObject({
      kind: "lab_environment_moved",
      data: { title: "Mine alone", path: `/lab/${due!.id}` },
    });

    // On purpose, for a security fix: a project still holding its version moves too, and its account is told.
    const [held] = await sql<{ id: string }[]>`
      insert into lab_projects (account_id, title, language, environment_version_id)
      values (${accountId}, 'Still held', 'python', ${versions[0]!.id}) returning id`;
    expect((await moveCourses(sql, academy)).projects).toBeGreaterThanOrEqual(1);
    const [after] = await sql`select environment_version_id from lab_projects where id = ${held!.id}`;
    expect(after!.environmentVersionId).toBe(versions[1]!.id);

    // The account's own session reads both, and marks them read.
    const list = await ctx.app.inject({ method: "GET", url: "/v1/notifications", headers: bearer(learner.token) });
    expect(list.statusCode).toBe(200);
    expect(list.json().unread).toBe(2);
    expect(
      list
        .json()
        .notifications.map((n: { path: string }) => n.path)
        .sort(),
    ).toEqual([`/lab/${due!.id}`, `/lab/${held!.id}`].sort());

    // Only its own: another account's entry and an organisation's entry stay out of its list, and naming their
    // ids marks nothing of theirs read.
    const other = await platformAccountSession(ctx);
    await sql.begin((tx) =>
      recordAccountNotification(tx, academy, other.user.id, {
        kind: "lab_environment_moved",
        data: { verdict: null, title: "Someone else's", courseTitle: null, path: "/lab/elsewhere" },
      }),
    );
    const otherHome = await companionHomeOf(ctx, other);
    const [theirs] = await sql<{ id: string }[]>`select id from notifications where user_id = ${otherHome.userId}`;
    const [org] = await sql<{ id: string }[]>`select id from notifications where user_id = ${userId} limit 1`;
    await sql`update notifications set read_at = null where id in (${theirs!.id}, ${org!.id})`;
    const foreign = [theirs!.id, org!.id];
    const named = await ctx.app.inject({
      method: "POST",
      url: "/v1/notifications/read",
      headers: bearer(learner.token),
      payload: { ids: foreign },
    });
    expect(named.json()).toEqual({ unread: 2 });
    const again = await ctx.app.inject({ method: "GET", url: "/v1/notifications", headers: bearer(learner.token) });
    expect(again.json().unread).toBe(2);
    expect(again.json().notifications.some((n: { id: string }) => foreign.includes(n.id))).toBe(false);

    const read = await ctx.app.inject({
      method: "POST",
      url: "/v1/notifications/read",
      headers: bearer(learner.token),
      payload: {},
    });
    expect(read.json()).toEqual({ unread: 0 });
    const untouched = await sql`select read_at from notifications where id in (${theirs!.id}, ${org!.id})`;
    expect(untouched.map((r) => r.readAt)).toEqual([null, null]);
    // The other account sees its own entry, unread.
    const theirList = await ctx.app.inject({ method: "GET", url: "/v1/notifications", headers: bearer(other.token) });
    expect(theirList.json()).toMatchObject({ unread: 1, notifications: [{ id: theirs!.id, title: "Someone else's" }] });
  });

  it("moves running class tasks with their copies on purpose, and tells the trainers", async () => {
    const sql = ctx.services.sql;
    const versions = await versionsOf(envId);
    const [cls] = await sql<{ id: string }[]>`
      insert into classes (tenant_id, name) values (${tenantId}, ${`Holds ${randomUUID().slice(0, 6)}`}) returning id`;
    await sql`insert into class_members (tenant_id, class_id, user_id, role) values (${tenantId}, ${cls!.id}, ${userId}, 'teacher')`;
    const [task] = await sql<{ id: string }[]>`
      insert into lab_class_tasks (tenant_id, class_id, title, language, environment_version_id)
      values (${tenantId}, ${cls!.id}, 'Loops', 'python', ${versions[0]!.id}) returning id`;
    const [ended] = await sql<{ id: string }[]>`
      insert into lab_class_tasks (tenant_id, class_id, title, language, environment_version_id, due_at)
      values (${tenantId}, ${cls!.id}, 'Old', 'python', ${versions[0]!.id}, now() - interval '40 days') returning id`;
    await sql`
      insert into lab_projects (tenant_id, owner_id, title, language, task_id, environment_version_id)
      values (${tenantId}, ${userId}, 'Loops', 'python', ${task!.id}, ${versions[0]!.id})`;
    const behind = await coursesBehind(sql);
    expect(behind.tasks.filter((t) => t.taskId === task!.id)).toEqual([
      expect.objectContaining({ title: "Loops", copies: 1 }),
    ]);
    // A task that ended is not running: it isn't moved.
    expect(behind.tasks.some((t) => t.taskId === ended!.id)).toBe(false);
    const moved = await moveCourses(sql, academy);
    expect(moved.tasks).toBeGreaterThanOrEqual(1);
    expect(moved.copies).toBeGreaterThanOrEqual(1);
    const [after] = await sql`select environment_version_id from lab_class_tasks where id = ${task!.id}`;
    expect(after!.environmentVersionId).toBe(versions[1]!.id);
    const [copy] = await sql`select environment_version_id from lab_projects where task_id = ${task!.id}`;
    expect(copy!.environmentVersionId).toBe(versions[1]!.id);
    const [old] = await sql`select environment_version_id from lab_class_tasks where id = ${ended!.id}`;
    expect(old!.environmentVersionId).toBe(versions[0]!.id);
    const notes =
      await sql`select data from notifications where user_id = ${userId} and kind = 'lab_environment_moved'`;
    expect(notes.map((n) => n.data.path)).toContain(`/lab/tasks/${task!.id}`);
    expect((await coursesBehind(sql)).tasks.some((t) => t.taskId === task!.id)).toBe(false);
  });
});
