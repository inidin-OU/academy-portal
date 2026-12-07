import type { AuthResponse } from "@academy/contracts";
import { withTenant } from "../src/db/client.js";
import { appendEvent } from "../src/events/outbox.js";
import { viewerOf } from "../src/knowledge/access.js";
import { refreshCourseAccess } from "../src/knowledge/course-access.js";
import { courseMaterial } from "../src/knowledge/course-material.js";
import { validateContent } from "../src/modules/catalog/content.js";
import * as catalog from "../src/modules/catalog/repo.js";
import type { TestContext } from "./helpers.js";

/**
 * A course drafted from the organisation's knowledge as the old generator left them before the one course factory
 * (ADR 0253, removed): a reading lesson per document the trainer may read, each standing on its document (content
 * hash, passages), marked as made by AI, open only as far as its sources' readers allow. Such drafts still exist;
 * they stay current (ADR 0017) and carry their sources' permissions (ADR 0515).
 */
export async function draftedFromKnowledge(
  ctx: TestContext,
  trainer: AuthResponse,
  request: { topicIds?: string[]; documentIds?: string[] },
): Promise<string> {
  const tenantId = trainer.user.tenantId;
  return withTenant(ctx.services.sql, { tenantId }, async (tx) => {
    const docs = await courseMaterial(
      tx,
      { topicIds: request.topicIds ?? [], documentIds: request.documentIds ?? [] },
      await viewerOf(tx, trainer.user.id),
    );
    const course = await catalog.createCourse(tx, {
      tenantId,
      title: `Course: ${docs[0]?.title ?? "Knowledge"}`,
      summary: "What staff need to know.",
      createdBy: trainer.user.id,
    });
    await tx`update courses set ai_generated = true where id = ${course.id}`;
    await appendEvent(
      tx,
      tenantId,
      "course.created",
      { courseId: course.id, title: course.title, createdBy: trainer.user.id },
      `courses/${course.id}`,
    );
    const module = await catalog.addModule(tx, { tenantId, courseId: course.id, title: "Module 1" });
    for (const d of docs) {
      const lesson = await catalog.addLearningObject(tx, {
        tenantId,
        moduleId: module.id,
        type: "reading",
        title: d.title,
        durationSeconds: 60,
        skillTags: [],
        content: validateContent("reading", { body: `From ${d.title} [1].` }),
      });
      await tx`
        insert into course_sources (tenant_id, course_id, learning_object_id, document_id, document_title, content_hash, chunk_ids)
        select ${tenantId}, ${course.id}, ${lesson.id}, d.id, ${d.title}, d.content_hash,
          coalesce((select array_agg(c.id order by c.seq) from knowledge_document_chunks c where c.document_id = d.id), '{}')
        from knowledge_documents d where d.id = ${d.id}`;
    }
    await refreshCourseAccess(tx, course.id);
    await tx`update courses set access = 'restricted' where id = ${course.id} and not course_knowledge_open(${course.id})`;
    await appendEvent(tx, tenantId, "course.updated", { courseId: course.id }, `courses/${course.id}`);
    return course.id as string;
  });
}
