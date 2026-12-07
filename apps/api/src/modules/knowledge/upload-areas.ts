/** The upload areas an administrator keeps, and the course factory's topics an area's documents can be given to. */
import type { FastifyInstance } from "fastify";
import { SaveKnowledgeUploadArea, type KnowledgeUploadAreaView } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { setKitTopics } from "../../knowledge/connectors.js";
import { uploadArea, uploadAreas, uploadConnector } from "../../knowledge/uploads.js";
import { IdParams, type UploadContext } from "./upload-shared.js";

const checkClasses = async (tx: Tx, ids: string[]) => {
  if (!ids.length) return;
  const [n] = await tx<{ n: number }[]>`select count(*)::int as n from classes where id = any(${ids}::uuid[])`;
  if ((n?.n ?? 0) !== new Set(ids).size)
    throw new HttpError(400, "validation_failed", "a class isn't the organisation's");
};
const setClasses = async (tx: Tx, tenantId: string, id: string, all: boolean, ids: string[]) => {
  await tx`delete from knowledge_source_classes where source_id = ${id}`;
  if (!all)
    for (const classId of new Set(ids))
      await tx`insert into knowledge_source_classes (tenant_id, source_id, class_id) values (${tenantId}, ${id}, ${classId})`;
};

/** The course factory's topics, the upload areas, and creating, changing and deleting an area. */
export function registerUploadAreas(app: FastifyInstance, { sql, admins, staff, tenant }: UploadContext) {
  // The topics of the organisation's course factory a source can be given to (ADR 0402): for administrators too,
  // who may not teach.
  app.get(
    "/v1/knowledge/kit-topics",
    staff,
    async (req): Promise<{ topics: { id: string; title: string; workPath: "org_internal" | "org_public" }[] }> => ({
      topics: await sql<{ id: string; title: string; workPath: "org_internal" | "org_public" }[]>`
      select id, title, work_path from kit_topics where tenant_id = ${req.user.tid} and archived_at is null order by title limit 500
    `,
    }),
  );

  // ── Upload areas ──

  app.get("/v1/knowledge/upload-areas", staff, async (req): Promise<{ areas: KnowledgeUploadAreaView[] }> => ({
    areas: await tenant(req, uploadAreas),
  }));

  app.post(
    "/v1/admin/knowledge/upload-areas",
    admins,
    async (req, reply): Promise<{ area: KnowledgeUploadAreaView }> => {
      const body = parseBody(SaveKnowledgeUploadArea, req.body);
      const { tid: tenantId, sub: actorId } = req.user;
      const area = await tenant(req, async (tx) => {
        await checkClasses(tx, body.audience.classIds);
        const connectorId = await uploadConnector(tx, tenantId, actorId);
        // Nothing to sync: the area is paused, and its documents come only by upload.
        const [row] = await tx<{ id: string }[]>`
        insert into knowledge_sources (tenant_id, connector_id, name, settings, content_policy, audience_all, sync_every, paused, created_by)
        values (${tenantId}, ${connectorId}, ${body.name}, '{}', 'files_allowed', ${body.audience.all}, interval '30 days', true, ${actorId})
        returning id
      `;
        await setClasses(tx, tenantId, row!.id, body.audience.all, body.audience.classIds);
        await setKitTopics(tx, sql, tenantId, { sourceId: row!.id, topicIds: body.kitTopicIds, actorId });
        await audit(tx, {
          tenantId,
          actorId,
          action: "knowledge.upload_area_created",
          target: `knowledge_source:${row!.id}`,
          details: { name: body.name, audience: body.audience, kitTopics: body.kitTopicIds },
        });
        return (await uploadArea(tx, row!.id))!;
      });
      return reply.status(201).send({ area });
    },
  );

  app.patch("/v1/admin/knowledge/upload-areas/:id", admins, async (req): Promise<{ area: KnowledgeUploadAreaView }> => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(SaveKnowledgeUploadArea, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    return {
      area: await tenant(req, async (tx) => {
        if (!(await uploadArea(tx, id))) throw notFound("upload area");
        await checkClasses(tx, body.audience.classIds);
        await tx`update knowledge_sources set name = ${body.name}, audience_all = ${body.audience.all}, updated_at = now() where id = ${id}`;
        await setClasses(tx, tenantId, id, body.audience.all, body.audience.classIds);
        await setKitTopics(tx, sql, tenantId, { sourceId: id, topicIds: body.kitTopicIds, actorId });
        await audit(tx, {
          tenantId,
          actorId,
          action: "knowledge.upload_area_changed",
          target: `knowledge_source:${id}`,
          details: { name: body.name, audience: body.audience, kitTopics: body.kitTopicIds },
        });
        return (await uploadArea(tx, id))!;
      }),
    };
  });

  // Deleting an area deletes everything read from its files.
  app.delete("/v1/admin/knowledge/upload-areas/:id", admins, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const { tid: tenantId, sub: actorId } = req.user;
    await tenant(req, async (tx) => {
      const area = await uploadArea(tx, id);
      if (!area) throw notFound("upload area");
      await tx`delete from knowledge_sources where id = ${id}`;
      await audit(tx, {
        tenantId,
        actorId,
        action: "knowledge.upload_area_deleted",
        target: `knowledge_source:${id}`,
        details: { name: area.name },
      });
    });
    return reply.status(204).send();
  });
}
