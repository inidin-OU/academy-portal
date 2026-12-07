import type { Tx } from "../db/client.js";
import { viewerFilter, type KnowledgeViewer } from "./access.js";

/** Documents a course draws on, at most. */
const MATERIAL = 40;

/**
 * The ready documents a course draws on: chosen ones and those of its confirmed topics, valuable and current first,
 * only those the viewer may read. Read by the course's knowledge audience and the classroom's material.
 */
export async function courseMaterial(
  tx: Tx,
  request: { topicIds: string[]; documentIds: string[] },
  viewer?: KnowledgeViewer,
) {
  return tx<{ id: string; title: string; docType: string | null; summary: string | null; date: Date | null }[]>`
    select d.id, coalesce(d.clean_title, d.title) as title, d.doc_type, d.summary, coalesce(d.valid_from, d.modified_at) as date
    from knowledge_documents d
    where d.status = 'ready'
      and (d.id = any(${request.documentIds}::uuid[])
        or (d.near_duplicate_of is null and exists (
          select 1 from knowledge_document_topics dt join knowledge_topics t on t.id = dt.topic_id and t.status = 'confirmed'
          where dt.document_id = d.id and dt.topic_id = any(${request.topicIds}::uuid[]))))
      ${viewerFilter(tx, viewer)}
    order by d.id = any(${request.documentIds}::uuid[]) desc, (d.training_value = 'high') desc, coalesce(d.valid_from, d.modified_at) desc nulls last, d.id
    limit ${MATERIAL}
  `;
}
