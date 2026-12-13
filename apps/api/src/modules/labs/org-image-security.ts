/**
 * A security state of an organisation's own lab image (ADR 0602; the console's ADR 0028). An administrator of
 * the organisation asks for it on the image: a new version
 * with the recipe of its newest version, each base its FROM line pins moved to the newest build under the same tag.
 * The organisation's nodes that have the image build it beside the version they run, without docker's cache
 * (labs/node-images.ts); the console's security watch checks the packages they report at once and notes per finding
 * whether it is fixed. Taking it on is choosing the version for the nodes (org-images.ts), never automatic.
 */

import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Sql } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { requirePermission, type Claims } from "../../auth/plugin.js";
import { IMAGE_BUILD_LEASE_MINUTES, securityBuildsTable } from "../../labs/node-images.js";
import { recipeHash } from "../../labs/recipes.js";
import { refreshBases, type Fetcher, type MovedBase } from "../../labs/registry.js";
import { findingsByImage } from "./org-image-findings.js";

/** A second security build of the same image waits this long: a double click makes one version, not two. */
const AGAIN_MINUTES = 5;

/** A node's state for a security build: built beside its version, taken on, or running it. */
type TrialState = "waiting" | "building" | "built" | "failed" | "assigned" | "active";

/** What the console's check found (lab_security_builds.result). */
interface BuildResult {
  findings: { advisory: string; package: string; severity: string; fixed: boolean; now: string | null }[];
  other: number;
  nodes: number;
}

/** A node's held build state, as the portal hands held builds out (claimHeld). */
function heldState(h: { buildStartedAt: Date; buildFinishedAt: Date | null; buildOk: boolean | null }): TrialState {
  if (h.buildOk === true) return "built";
  if (h.buildOk === false) return "failed";
  const running = !h.buildFinishedAt && Date.now() - h.buildStartedAt.getTime() < IMAGE_BUILD_LEASE_MINUTES * 60_000;
  return running ? "building" : "waiting";
}

/** The organisation's security builds per image id, newest first (at most three each), with their nodes and check. */
export async function securityBuildsByImage(sql: Sql, tenantId: string) {
  const out = new Map<string, Awaited<ReturnType<typeof buildRows>>>();
  if (!(await securityBuildsTable(sql))) return out;
  for (const b of await buildRows(sql, tenantId)) {
    const list = out.get(b.imageId) ?? [];
    if (list.length < 3) out.set(b.imageId, [...list, b]);
  }
  return out;
}

async function buildRows(sql: Sql, tenantId: string) {
  const builds = await sql<
    {
      versionId: string;
      imageId: string;
      number: number;
      fromNumber: number;
      bases: MovedBase[];
      requestedAt: Date;
      checkedAt: Date | null;
      result: BuildResult | null;
      checkError: string | null;
    }[]
  >`
    select b.version_id, b.image_id, v.number, b.from_number, b.bases, b.requested_at, b.checked_at, b.result, b.check_error
    from lab_security_builds b
    join lab_image_versions v on v.id = b.version_id
    join lab_images i on i.id = b.image_id and i.tenant_id = ${tenantId}
    order by b.requested_at desc limit 100`;
  if (!builds.length) return [];
  const nodes = await sql<{ imageId: string; nodeId: string; wanted: number | null; active: number | null }[]>`
    select ni.image_id, ni.node_id, w.number as wanted, a.number as active
    from lab_node_images ni
    left join lab_image_versions w on w.id = ni.wanted_version
    left join lab_image_versions a on a.id = ni.active_version
    where ni.wanted_version is not null and ni.image_id = any(${builds.map((b) => b.imageId)}::uuid[])`;
  const holds = await sql<
    { nodeId: string; versionId: string; buildStartedAt: Date; buildFinishedAt: Date | null; buildOk: boolean | null }[]
  >`
    select node_id, version_id, build_started_at, build_finished_at, build_ok from lab_node_image_holds
    where version_id = any(${builds.map((b) => b.versionId)}::uuid[])`;
  return builds.map((b) => ({
    ...b,
    requestedAt: b.requestedAt.toISOString(),
    checkedAt: b.checkedAt?.toISOString() ?? null,
    nodes: nodes
      .filter((n) => n.imageId === b.imageId)
      .map((n) => {
        const h = holds.find((x) => x.nodeId === n.nodeId && x.versionId === b.versionId);
        const state: TrialState =
          n.active === b.number ? "active" : n.wanted === b.number ? "assigned" : h ? heldState(h) : "waiting";
        return { nodeId: n.nodeId, wanted: n.wanted, state };
      }),
  }));
}

/** The image's open findings as targets: once per advisory and package, the worst (findingsByImage orders so). */
async function targetsOf(sql: Sql, tenantId: string, key: string) {
  const out = new Map<string, { advisory: string; package: string; version: string; severity: string }>();
  for (const f of (await findingsByImage(sql, tenantId)).get(key) ?? [])
    if (!out.has(`${f.advisory}|${f.package}`))
      out.set(`${f.advisory}|${f.package}`, {
        advisory: f.advisory,
        package: f.package,
        version: f.installed,
        severity: f.severity,
      });
  return [...out.values()];
}

/** What the routes of org-images.ts hand over: its checks, its audit and its view. */
interface Helpers {
  sql: Sql;
  need: (tenantId: string) => Promise<void>;
  own: (tenantId: string, id: string) => Promise<{ id: string; key: string; archivedAt: Date | null }>;
  record: (claims: Claims, action: string, target: string, details?: Record<string, unknown>) => Promise<unknown>;
  view: (tenantId: string) => Promise<Record<string, unknown>>;
}

/** POST /v1/admin/lab-images/:id/security-build: the organisation's administrators ask for a security state. */
export async function orgImageSecurityRoutes(
  app: FastifyInstance,
  { sql, need, own, record, view }: Helpers,
  fetch: Fetcher = (url, init) => globalThis.fetch(url, init),
) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  app.post<{ Params: { id: string } }>("/v1/admin/lab-images/:id/security-build", admins, async (req, reply) => {
    await need(req.user.tid);
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const image = await own(req.user.tid, id);
    if (image.archivedAt) throw new HttpError(409, "lab_image_archived", "the image is archived");
    if (!(await securityBuildsTable(sql)))
      throw new HttpError(409, "lab_security_builds_unavailable", "the platform's console isn't updated for this yet");
    const [recent] = await sql`
      select 1 from lab_security_builds where image_id = ${id}
        and requested_at > now() - make_interval(mins => ${AGAIN_MINUTES})`;
    if (recent)
      throw new HttpError(409, "lab_security_build_recent", "a security build of this image was just asked for");
    const [v] = await sql<{ number: number; recipe: { files: Record<string, string>; smoke: string | null } }[]>`
      select number, recipe from lab_image_versions where image_id = ${id} order by number desc limit 1`;
    if (!v) throw new HttpError(404, "not_found", "the image has no version");
    let refreshed: Awaited<ReturnType<typeof refreshBases>>;
    try {
      refreshed = await refreshBases(Buffer.from(v.recipe.files.Dockerfile ?? "", "base64").toString("utf8"), fetch);
    } catch (err) {
      const why = (err instanceof Error ? err.message : String(err)).slice(0, 200);
      throw new HttpError(502, "lab_registry_failed", `the registry of a base gave no answer: ${why}`);
    }
    const files = { ...v.recipe.files, Dockerfile: Buffer.from(refreshed.dockerfile, "utf8").toString("base64") };
    const contents = Object.entries(files).map(([path, b64]) => ({ path, content: Buffer.from(b64, "base64") }));
    const bytes = contents.reduce((n, f) => n + f.content.length, 0) + (v.recipe.smoke?.length ?? 0);
    const recipe = { files, smoke: v.recipe.smoke };
    const targets = await targetsOf(sql, req.user.tid, image.key);
    const number = await sql.begin(async (tx) => {
      const [made] = await tx<{ id: string; number: number }[]>`
        insert into lab_image_versions (image_id, number, recipe, recipe_hash, size_bytes, created_by)
        select ${id}, coalesce(max(number), 0) + 1, ${tx.json(recipe as never)}, ${recipeHash(contents)}, ${bytes}, ${req.user.sub}
        from lab_image_versions where image_id = ${id}
        returning id, number`;
      if (!made) throw new HttpError(500, "lab_image_version_failed", "the version could not be made");
      await tx`
        insert into lab_security_builds (version_id, image_id, from_number, bases, targets, requested_by, requested_in)
        values (${made.id}, ${id}, ${v.number}, ${JSON.stringify(refreshed.bases)}::text::jsonb,
          ${JSON.stringify(targets)}::text::jsonb, ${req.user.sub}, 'portal')`;
      return made.number;
    });
    await record(req.user, "lab_image_security_build", `lab_image:${id}`, {
      key: image.key,
      number,
      bases: refreshed.bases,
      targets: targets.length,
    });
    return reply.code(201).send({ number, ...(await view(req.user.tid)) });
  });
}
