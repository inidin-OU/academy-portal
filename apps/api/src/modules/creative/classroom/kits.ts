/**
 * The organisation's material kits with their versions, and the kit a course needs. These routes sit
 * outside any room: they are for the organisation's trainers.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { KitInput, kitTotalCents, type CourseMaterial, type Kit } from "@academy/contracts";
import { audit } from "../../../compliance/audit.js";
import { withTenant, type Tx } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { checkKitItems } from "../material-catalog.js";
import { VERSION, loadKitVersion, versionJson, type VersionRow } from "./kit-versions.js";
import { KitId, type ClassroomContext } from "./shared.js";

async function kits(tx: Tx, id?: string): Promise<Kit[]> {
  const rows = await tx<
    (VersionRow & { archived: boolean; updatedAt: Date; courses: { id: string; title: string }[] | null })[]
  >`
      select ${VERSION(tx)}, k.archived, k.updated_at,
        (select json_agg(json_build_object('id', c.id, 'title', c.title) order by c.title) from courses c
          join material_kit_versions kv on kv.id = c.material_kit_version_id where kv.kit_id = k.id and c.status <> 'archived') as courses
      from material_kits k
      join lateral (select * from material_kit_versions v where v.kit_id = k.id order by number desc limit 1) v on true
      where ${id ? tx`k.id = ${id}` : tx`true`} order by k.archived, k.title limit 500`;
  return rows.map(({ archived, updatedAt, courses, ...v }) => ({
    id: v.kitId,
    title: v.title,
    archived,
    current: versionJson(v),
    courses: courses ?? [],
    updatedAt: updatedAt.toISOString(),
  }));
}
async function addVersion(tx: Tx, tenantId: string, userId: string, kitId: string, body: KitInput) {
  await checkKitItems(tx, body.items);
  const [n] = await tx<
    { next: number }[]
  >`select coalesce(max(number), 0) + 1 as next from material_kit_versions where kit_id = ${kitId}`;
  await tx`insert into material_kit_versions (tenant_id, kit_id, number, delivery, items, instructions, shipping_cents, currency, total_cents, created_by)
      values (${tenantId}, ${kitId}, ${n!.next}, ${body.delivery}, ${tx.json(body.items)}, ${body.instructions}, ${body.shippingCents}, ${body.currency}, ${kitTotalCents(body)}, ${userId})`;
}

export function registerKits(app: FastifyInstance, { sql, teaching }: ClassroomContext) {
  app.get("/v1/kits", teaching, async (req) => {
    return { kits: await withTenant(sql, { tenantId: req.user.tid }, (tx) => kits(tx)) };
  });
  app.post("/v1/kits", teaching, async (req, reply) => {
    const body = parseBody(KitInput, req.body);
    const user = req.user;
    const kit = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [n] = await tx<{ n: number }[]>`select count(*)::int as n from material_kits`;
      if (n!.n >= 500) throw new HttpError(409, "kit_limit", "at most 500 kits per organisation");
      const [k] = await tx<
        { id: string }[]
      >`insert into material_kits (tenant_id, title, created_by) values (${user.tid}, ${body.title}, ${user.sub}) returning id`;
      await addVersion(tx, user.tid, user.sub, k!.id, body);
      await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "kit.created", target: `kit:${k!.id}` });
      return (await kits(tx, k!.id))[0]!;
    });
    return reply.status(201).send({ kit });
  });
  /** A change is a new version; projects and courses keep the one they took until someone picks the new one. */
  app.put("/v1/kits/:id", teaching, async (req) => {
    const { id } = KitId.parse(req.params);
    const body = parseBody(KitInput, req.body);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [k] =
        await tx`update material_kits set title = ${body.title}, updated_at = now() where id = ${id} and not archived returning id`;
      if (!k) throw notFound("kit");
      const [count] = await tx<
        { n: number }[]
      >`select count(*)::int as n from material_kit_versions where kit_id = ${id}`;
      if (count!.n >= 200) throw new HttpError(409, "kit_limit", "at most 200 versions per kit");
      await addVersion(tx, user.tid, user.sub, id, body);
      await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "kit.changed", target: `kit:${id}` });
      return { kit: (await kits(tx, id))[0]! };
    });
  });
  app.patch("/v1/kits/:id", teaching, async (req) => {
    const { id } = KitId.parse(req.params);
    const { archived } = parseBody(z.object({ archived: z.boolean() }), req.body);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [k] =
        await tx`update material_kits set archived = ${archived}, updated_at = now() where id = ${id} returning id`;
      if (!k) throw notFound("kit");
      return { kit: (await kits(tx, id))[0]! };
    });
  });
}

const courseMaterial = async (tx: Tx, courseId: string): Promise<CourseMaterial | null> => {
  const [c] = await tx<
    { versionId: string | null }[]
  >`select material_kit_version_id as version_id from courses where id = ${courseId}`;
  const v = c?.versionId ? await loadKitVersion(tx, c.versionId) : null;
  return v ? { kitVersionId: v.id, title: v.title, totalCents: v.totalCents, currency: v.currency } : null;
};

export function registerCourseMaterial(app: FastifyInstance, { sql, teaching }: ClassroomContext) {
  app.get("/v1/courses/:id/material", { preHandler: [app.authenticate] }, async (req) => {
    const { id } = KitId.parse(req.params);
    return { material: await withTenant(sql, { tenantId: req.user.tid }, (tx) => courseMaterial(tx, id)) };
  });
  /** The kit a course needs (ADR 0086): its cost is the trainer's planning figure; learners see only the course's price. */
  app.put("/v1/courses/:id/material", teaching, async (req) => {
    const { id } = KitId.parse(req.params);
    const { kitVersionId } = parseBody(z.object({ kitVersionId: z.uuid().nullable() }), req.body);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      if (kitVersionId && !(await loadKitVersion(tx, kitVersionId))) throw notFound("kit");
      const [c] =
        await tx`update courses set material_kit_version_id = ${kitVersionId}, updated_at = now() where id = ${id} returning id`;
      if (!c) throw notFound("course");
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "course.material_changed",
        target: `course:${id}`,
        details: { kitVersionId },
      });
      return { material: await courseMaterial(tx, id) };
    });
  });
}
