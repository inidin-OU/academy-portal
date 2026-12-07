import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  CourseAudiencePreview,
  type CourseKnowledgeAudience,
  type CourseSourceView,
  type KnowledgeTopicChoice,
} from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { viewerFilter, viewerOf } from "../../knowledge/access.js";
import { courseAudience, materialAudience } from "../../knowledge/course-access.js";
import { courseMaterial } from "../../knowledge/course-material.js";
import { knowledgeEnabled } from "../mentor/access.js";
import type { LlmResolver } from "../../ai/resolver.js";

const IdParams = z.object({ id: z.uuid() });

/** What a course rests on in the organisation's knowledge (ADR 0017): topics, audiences and sources, for trainers. */
export async function knowledgeCourseRoutes(app: FastifyInstance, { sql }: { sql: Sql; llm: LlmResolver }) {
  const trainers = {
    preHandler: [
      app.authenticate,
      requirePermission("teach"),
      async (req: { user: { tid: string } }) => {
        if (!(await knowledgeEnabled(sql, req.user.tid)))
          throw new HttpError(409, "knowledge_disabled", "knowledge sources aren't switched on for your organisation");
      },
    ],
  };

  /** Confirmed topics with their released documents, to choose what a course is about. */
  app.get("/v1/knowledge/topics", trainers, async (req): Promise<{ topics: KnowledgeTopicChoice[] }> =>
    withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      // Counted as the trainer sees them (ADR 0020).
      const viewer = await viewerOf(tx, req.user.sub);
      return {
        topics: await tx<KnowledgeTopicChoice[]>`
          select t.id, t.name, t.parent_id,
            (select count(*)::int from knowledge_document_topics dt join knowledge_documents d on d.id = dt.document_id
             where dt.topic_id = t.id and d.status = 'ready' ${viewerFilter(tx, viewer)}) as documents
          from knowledge_topics t
          where t.status = 'confirmed'
          order by lower(t.name)
        `,
      };
    }),
  );

  // Drafting a course from knowledge sources went with the course factory (ADR 0252): a trainer uses its internal path.

  /** Where each lesson of a course came from, and whether the document changed since. */
  /** Before drafting: who could take a course made from this choice, by the permissions of its documents. */
  app.post("/v1/knowledge/course-audience", trainers, async (req): Promise<CourseKnowledgeAudience> => {
    const choice = CourseAudiencePreview.parse(req.body ?? {});
    return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const material = await courseMaterial(tx, choice, await viewerOf(tx, req.user.sub));
      return materialAudience(
        tx,
        material.map((m) => m.id),
      );
    });
  });

  /** Who may take a course drafted from knowledge: those who may read every source it stands on (ADR 0020). */
  app.get(
    "/v1/courses/:id/knowledge-audience",
    { preHandler: [app.authenticate, requirePermission("teach")] },
    async (req): Promise<CourseKnowledgeAudience> => {
      const { id } = IdParams.parse(req.params);
      return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
        const [course] = await tx`select 1 from courses where id = ${id}`;
        if (!course) throw notFound("course");
        return courseAudience(tx, id);
      });
    },
  );

  app.get(
    "/v1/courses/:id/sources",
    { preHandler: [app.authenticate, requirePermission("teach")] },
    async (req): Promise<{ lessons: CourseSourceView[] }> => {
      const { id } = IdParams.parse(req.params);
      return withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
        const [course] = await tx`select id from courses where id = ${id}`;
        if (!course) throw notFound("course");
        const rows = await tx<
          {
            learningObjectId: string;
            id: string | null;
            title: string;
            link: string | null;
            changed: boolean;
            gone: boolean;
          }[]
        >`
        select s.learning_object_id, d.id, coalesce(d.title, s.document_title) as title, d.link,
          (d.id is not null and d.content_hash is distinct from s.content_hash) as changed,
          (d.id is null or d.status <> 'ready') as gone
        from course_sources s
        join learning_objects lo on lo.id = s.learning_object_id
        join course_modules m on m.id = lo.module_id
        left join knowledge_documents d on d.id = s.document_id
        where s.course_id = ${id}
        order by m.position, lo.position, s.id
      `;
        const lessons = new Map<string, CourseSourceView>();
        for (const { learningObjectId, ...doc } of rows) {
          const entry = lessons.get(learningObjectId) ?? { learningObjectId, documents: [] };
          entry.documents.push(doc);
          lessons.set(learningObjectId, entry);
        }
        return { lessons: [...lessons.values()] };
      });
    },
  );
}
