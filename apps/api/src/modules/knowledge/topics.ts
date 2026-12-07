/** The knowledge topic routes: the topic list and its edits, confirming the structure, and the knowledge map. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  ConfirmKnowledgeTopics,
  CreateKnowledgeTopic,
  UpdateKnowledgeTopic,
  type KnowledgeMap,
  type KnowledgeMapTopic,
  type KnowledgeTopicList,
  type KnowledgeTopicView,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { enqueueJob } from "../../knowledge/job-queue.js";
import { confirmTopics } from "../../knowledge/topics.js";
import { knowledgeEnabled } from "../mentor/access.js";
import { tenantDaySql, tenantPeriodStartSql } from "../../time/customer.js";

const IdParams = z.object({ id: z.uuid() });

/** The topics with their document counts, confirmed first. */
const topics = (tx: Tx) => tx<KnowledgeTopicView[]>`
  select t.id, t.name, t.description, t.parent_id, t.status, t.skill_id,
    (select count(*)::int from knowledge_document_topics dt where dt.topic_id = t.id) as documents
  from knowledge_topics t order by t.status desc, lower(t.name)
`;
/** One topic, or 404. */
const load = async (tx: Tx, id: string) => {
  const [t] = await tx<
    { id: string; name: string; status: "proposed" | "confirmed"; skillId: string | null }[]
  >`select id, name, status, skill_id from knowledge_topics where id = ${id}`;
  if (!t) throw notFound("topic");
  return t;
};
/** A parent must exist, differ from the topic, and sit at the top level. */
const checkParent = async (tx: Tx, id: string | null, parentId: string | null | undefined) => {
  if (!parentId) return;
  if (parentId === id) throw new HttpError(400, "topic_parent_invalid", "a topic can't be its own parent");
  const [p] = await tx<{ parentId: string | null }[]>`select parent_id from knowledge_topics where id = ${parentId}`;
  if (!p) throw new HttpError(400, "topic_parent_invalid", "the parent topic doesn't exist");
  // One level: the parent may not have a parent itself.
  if (p.parentId) throw new HttpError(400, "topic_parent_invalid", "topics nest one level deep");
};
/** A unique-name violation. */
const taken = (err: unknown) => err instanceof Error && "code" in err && (err as { code: string }).code === "23505";

/** The administrators' route options: only with knowledge sources switched on. */
function topicAdmins(app: FastifyInstance, sql: Sql) {
  return {
    preHandler: [
      app.authenticate,
      requirePermission("manageOrg"),
      async (req: { user: { tid: string } }) => {
        if (!(await knowledgeEnabled(sql, req.user.tid)))
          throw new HttpError(409, "knowledge_disabled", "knowledge sources aren't switched on for your organisation");
      },
    ],
  };
}

/** What the parts of the topic routes share: the database and the route options, built once. */
type TopicContext = { sql: Sql; admins: ReturnType<typeof topicAdmins> };

/** Topics of an organisation's knowledge, their confirmation, and the knowledge map (ADR 0016). */
export async function knowledgeTopicRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const ctx: TopicContext = { sql, admins: topicAdmins(app, sql) };
  registerTopics(app, ctx);
  registerTopicReview(app, ctx);
}

/** The topics: the list, a new topic, changing or merging one, and removing one. */
function registerTopics(app: FastifyInstance, { sql, admins }: TopicContext) {
  app.get("/v1/admin/knowledge/topics", admins, async (req): Promise<KnowledgeTopicList> =>
    withTenant(sql, { tenantId: req.user.tid }, async (tx) => ({
      topics: await topics(tx),
      jobs: (
        await tx<
          { kind: "taxonomy" | "classify"; status: "queued" | "running" | "done" | "failed"; updatedAt: Date }[]
        >`
          select distinct on (kind) kind, status, updated_at from knowledge_jobs order by kind, created_at desc
        `
      ).map((j) => ({ ...j, updatedAt: j.updatedAt.toISOString() })),
    })),
  );

  /** A new topic: confirmed (and a skill) once the organisation has a confirmed structure, else a proposal. */
  app.post("/v1/admin/knowledge/topics", admins, async (req, reply) => {
    const body = parseBody(CreateKnowledgeTopic, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    const topic = await withTenant(sql, { tenantId }, async (tx) => {
      await checkParent(tx, null, body.parentId);
      const [confirmed] = await tx`select 1 from knowledge_topics where status = 'confirmed' limit 1`;
      const [t] = await tx<{ id: string }[]>`
        insert into knowledge_topics (tenant_id, name, description, parent_id) values (${tenantId}, ${body.name}, ${body.description}, ${body.parentId})
        returning id
      `.catch((err: unknown) => {
        throw taken(err) ? new HttpError(409, "topic_exists", "a topic of that name exists") : err;
      });
      if (confirmed) await confirmTopics(tx, tenantId, [t!.id], actorId);
      await audit(tx, { tenantId, actorId, action: "knowledge.topic_created", target: `knowledge_topic:${t!.id}` });
      return (await topics(tx)).find((x) => x.id === t!.id)!;
    });
    reply.status(201);
    return { topic };
  });

  app.patch("/v1/admin/knowledge/topics/:id", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateKnowledgeTopic, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    return withTenant(sql, { tenantId }, async (tx) => {
      const current = await load(tx, id);
      if (body.mergeInto) {
        if (body.mergeInto === id)
          throw new HttpError(400, "topic_merge_invalid", "a topic can't be merged into itself");
        await load(tx, body.mergeInto);
        await tx`
          insert into knowledge_document_topics (tenant_id, document_id, topic_id, confidence)
          select tenant_id, document_id, ${body.mergeInto}, confidence from knowledge_document_topics where topic_id = ${id}
          on conflict do nothing
        `;
        await tx`update knowledge_topics set parent_id = null where parent_id = ${id}`;
        await tx`delete from knowledge_topics where id = ${id}`;
        await audit(tx, {
          tenantId,
          actorId,
          action: "knowledge.topic_merged",
          target: `knowledge_topic:${id}`,
          details: { into: body.mergeInto },
        });
        return { topics: await topics(tx) };
      }
      if (body.parentId !== undefined) await checkParent(tx, id, body.parentId);
      if (body.parentId) {
        const [children] = await tx`select 1 from knowledge_topics where parent_id = ${id} limit 1`;
        if (children) throw new HttpError(400, "topic_parent_invalid", "topics nest one level deep");
      }
      await tx`
        update knowledge_topics set name = coalesce(${body.name ?? null}, name), description = coalesce(${body.description ?? null}, description),
          parent_id = ${body.parentId === undefined ? tx`parent_id` : body.parentId}, updated_at = now()
        where id = ${id}
      `.catch((err: unknown) => {
        throw taken(err) ? new HttpError(409, "topic_exists", "a topic of that name exists") : err;
      });
      // A confirmed topic's skill follows its name.
      if (body.name && current.skillId) await tx`update skills set name = ${body.name} where id = ${current.skillId}`;
      await audit(tx, { tenantId, actorId, action: "knowledge.topic_updated", target: `knowledge_topic:${id}` });
      return { topics: await topics(tx) };
    });
  });

  /** Removes the topic; its documents stay, a confirmed topic's skill too (lessons may use it). */
  app.delete("/v1/admin/knowledge/topics/:id", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { tid: tenantId, sub: actorId } = req.user;
    return withTenant(sql, { tenantId }, async (tx) => {
      await load(tx, id);
      await tx`update knowledge_topics set parent_id = null where parent_id = ${id}`;
      await tx`delete from knowledge_topics where id = ${id}`;
      await audit(tx, { tenantId, actorId, action: "knowledge.topic_deleted", target: `knowledge_topic:${id}` });
      return { topics: await topics(tx) };
    });
  });
}

/** Confirming the structure, proposing it again, and the knowledge map. */
function registerTopicReview(app: FastifyInstance, { sql, admins }: TopicContext) {
  app.post("/v1/admin/knowledge/topics/confirm", admins, async (req) => {
    const { topicIds } = parseBody(ConfirmKnowledgeTopics, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    return withTenant(sql, { tenantId }, async (tx) => {
      const confirmed = await confirmTopics(tx, tenantId, topicIds ?? null, actorId);
      await audit(tx, { tenantId, actorId, action: "knowledge.topics_confirmed", details: { count: confirmed } });
      return { confirmed, topics: await topics(tx) };
    });
  });

  /** Proposes the structure (again) from the documents analysed so far. */
  app.post("/v1/admin/knowledge/topics/propose", admins, async (req, reply) => {
    const { tid: tenantId, sub: actorId } = req.user;
    const queued = await withTenant(sql, { tenantId }, (tx) => enqueueJob(tx, tenantId, "taxonomy", actorId));
    if (!queued) throw new HttpError(409, "job_running", "a proposal is being made");
    reply.status(202);
    return { queued };
  });

  app.get("/v1/admin/knowledge/map", admins, async (req): Promise<KnowledgeMap> =>
    withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const totals = await tx<
        { status: string; n: number }[]
      >`select status, count(*)::int as n from knowledge_documents group by status`;
      const rows = await tx<
        (Omit<KnowledgeMapTopic, "types" | "sources"> & {
          types: Record<string, number> | null;
          sources: string[] | null;
        })[]
      >`
        select t.id, t.name, t.parent_id, t.status,
          count(d.id)::int as documents,
          count(d.id) filter (where d.training_value = 'high')::int as high_value,
          count(d.id) filter (where d.valid_until < ${tenantDaySql(tx)} or d.modified_at < now() - interval '2 years')::int as stale,
          count(d.id) filter (where d.status = 'review')::int as review,
          (select count(*)::int from knowledge_conflicts c where c.status = 'open' and exists (
             select 1 from knowledge_document_topics x where x.topic_id = t.id and x.document_id in (c.document_a, c.document_b))) as conflicts,
          (select json_object_agg(x.doc_type, x.n) from (
             select d2.doc_type, count(*)::int as n from knowledge_document_topics dt2 join knowledge_documents d2 on d2.id = dt2.document_id
             where dt2.topic_id = t.id and d2.doc_type is not null group by d2.doc_type) x) as types,
          (select array_agg(distinct s.name order by s.name) from knowledge_document_topics dt3
             join knowledge_documents d3 on d3.id = dt3.document_id join knowledge_sources s on s.id = d3.source_id where dt3.topic_id = t.id) as sources
        from knowledge_topics t
        left join knowledge_document_topics dt on dt.topic_id = t.id
        left join knowledge_documents d on d.id = dt.document_id
        group by t.id order by t.status desc, count(d.id) desc, lower(t.name)
      `;
      const [unfiled] = await tx<{ n: number }[]>`
        select count(*)::int as n from knowledge_documents d where d.analysed_at is not null and d.status in ('ready', 'review')
          and not exists (select 1 from knowledge_document_topics dt where dt.document_id = d.id)
      `;
      const [usage] = await tx<{ tokens: number; calls: number }[]>`
        select coalesce(sum(input_tokens + output_tokens + cache_read_tokens + cache_write_tokens), 0)::float8 as tokens, count(*)::int as calls
        from ai_usage where feature like 'knowledge_%' and created_at >= ${tenantPeriodStartSql(tx, "month")}
      `;
      return {
        totals: {
          documents: totals.reduce((n, t) => n + t.n, 0),
          ...Object.fromEntries(totals.map((t) => [t.status, t.n])),
        },
        topics: rows.map((r) => ({ ...r, types: r.types ?? {}, sources: r.sources ?? [] })),
        unfiled: unfiled!.n,
        usage: usage!,
      };
    }),
  );
}
