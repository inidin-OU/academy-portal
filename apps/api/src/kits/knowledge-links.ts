import type { Sql, Tx } from "../db/client.js";
import { refreshCourseAccess } from "../knowledge/course-access.js";
import type { JobRow } from "./factory.js";
import type { ResearchDeps } from "./research.js";

/**
 * Which of an organisation's knowledge a course of the course factory stands on (ADR 0515). The
 * research reads passages of the organisation's documents (ADR 0245, 0402); what reached the pages a
 * job writes from is kept per job with the document's content at that time. When the course is
 * made, each block's lesson stands on what the jobs of its version read: its course_sources, which
 * the freshness scan (ADR 0019) and the course's access by the documents' readers (ADR 0020) read.
 */

/** A passage of the organisation's knowledge as the research gets it: where it comes from. */
export interface KnowledgePassageRef {
  documentId: string;
  chunkId: string;
  /** The document's content when the passage was read. */
  contentHash: string | null;
}

interface ReadDocument {
  documentId: string;
  title: string;
  contentHash: string | null;
  chunkIds: Set<string>;
}

/** The documents a research step read, by the address its pages carry. */
export type KnowledgeRead = Map<string, ReadDocument>;

/** The research's tools with its knowledge search watched: each passage it returns is noted by its page's address. */
export function watchKnowledge<T extends Pick<ResearchDeps, "orgKnowledge">>(t: T, read: KnowledgeRead): T {
  const search = t.orgKnowledge;
  if (!search) return t;
  return {
    ...t,
    orgKnowledge: async (...args: Parameters<typeof search>) => {
      const hits = await search(...args);
      for (const h of hits) {
        if (!h.document) continue;
        const doc = read.get(h.url) ?? {
          documentId: h.document.documentId,
          title: h.title,
          contentHash: h.document.contentHash,
          chunkIds: new Set<string>(),
        };
        doc.chunkIds.add(h.document.chunkId);
        read.set(h.url, doc);
      }
      return hits;
    },
  };
}

/** The content of these documents of the organisation now, for the passages just read from them. */
export async function contentHashes(
  sql: Sql,
  tenantId: string,
  documentIds: string[],
): Promise<Map<string, string | null>> {
  if (!documentIds.length) return new Map();
  const rows = await sql<{ id: string; contentHash: string | null }[]>`
    select id, content_hash from knowledge_documents where tenant_id = ${tenantId} and id = any(${[...new Set(documentIds)]}::uuid[])
  `;
  return new Map(rows.map((r) => [r.id, r.contentHash]));
}

/** Keeps for the job the documents among `read` whose pages the answer passes on to the step (the pages it writes from). */
export async function keepKnowledge(
  sql: Sql,
  job: Pick<JobRow, "id" | "tenantId">,
  read: KnowledgeRead,
  pages: Record<string, unknown>,
): Promise<void> {
  if (!job.tenantId) return;
  for (const [url, d] of read) {
    if (!(url in pages)) continue;
    // A document read twice in a job keeps its first content: the older the hash, the sooner a change is flagged.
    await sql`
      insert into kit_job_knowledge (job_id, tenant_id, document_id, document_title, url, content_hash, chunk_ids)
      select ${job.id}, ${job.tenantId}, d.id, ${d.title.slice(0, 500)}, ${url}, ${d.contentHash}, ${[...d.chunkIds]}::bigint[]
      from knowledge_documents d where d.id = ${d.documentId} and d.tenant_id = ${job.tenantId}
      on conflict (job_id, document_id) do update set
        chunk_ids = array(select distinct unnest(kit_job_knowledge.chunk_ids || excluded.chunk_ids) order by 1),
        content_hash = coalesce(kit_job_knowledge.content_hash, excluded.content_hash)
    `;
  }
}

/** An earlier answer that serves this job: the documents its job read for the sources it rests on become this job's too. */
export async function reuseKnowledge(
  sql: Sql,
  job: Pick<JobRow, "id" | "tenantId">,
  fromJob: string | null,
  urls: string[],
): Promise<void> {
  if (!job.tenantId || !fromJob || fromJob === job.id || !urls.length) return;
  await sql`
    insert into kit_job_knowledge (job_id, tenant_id, document_id, document_title, url, content_hash, chunk_ids, read_at)
    select ${job.id}, k.tenant_id, k.document_id, k.document_title, k.url, k.content_hash, k.chunk_ids, k.read_at
    from kit_job_knowledge k
    where k.job_id = ${fromJob} and k.tenant_id = ${job.tenantId} and k.url = any(${urls}::text[]) and k.document_id is not null
    on conflict (job_id, document_id) do nothing
  `;
}

/**
 * A block's lesson stands on what the jobs of its version read: its course_sources, one per
 * document, in the course's organisation only. A document gone since keeps its title and no link,
 * so the next scan flags the lesson.
 */
export async function linkLessonKnowledge(
  tx: Tx,
  lesson: { tenantId: string; courseId: string; learningObjectId: string; versionId: string },
): Promise<number> {
  const rows = await tx`
    with used as (
      select k.document_id, k.document_title, k.content_hash, k.read_at, c.chunk_id
      from kit_job_knowledge k join kit_jobs j on j.id = k.job_id
      left join lateral unnest(k.chunk_ids) as c (chunk_id) on true
      where j.version_id = ${lesson.versionId} and k.tenant_id = ${lesson.tenantId}
    )
    insert into course_sources (tenant_id, course_id, learning_object_id, document_id, document_title, content_hash, chunk_ids)
    select ${lesson.tenantId}, ${lesson.courseId}, ${lesson.learningObjectId}, document_id, min(document_title),
      -- Of several jobs, the oldest content: a change since any of them is flagged.
      (array_agg(content_hash order by read_at))[1],
      coalesce(array_agg(distinct chunk_id) filter (where chunk_id is not null), '{}')
    from used group by document_id
    on conflict (learning_object_id, document_id) do nothing
    returning id
  `;
  return rows.length;
}

/** After the course's lessons are linked: their documents' readers limit who may take it (ADR 0020). */
export async function settleCourseKnowledge(tx: Tx, courseId: string, topicId: string): Promise<void> {
  await tx`update courses set kit_topic_id = ${topicId} where id = ${courseId}`;
  await refreshCourseAccess(tx, courseId);
}
