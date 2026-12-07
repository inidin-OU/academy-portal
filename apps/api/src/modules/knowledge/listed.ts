import type postgres from "postgres";
import type { Tx } from "../../db/client.js";

/**
 * Writes the items a connector listed: new ones and changed ones (another etag) wait for their
 * content, unchanged ones keep theirs, and one to be skipped stays as it is (ADR 0494).
 */
export function upsertListed(tx: Tx, tenantId: string, sourceId: string, rows: Record<string, unknown>[]) {
  return tx<{ id: string; externalId: string; status: string; statusReason: string | null }[]>`
    insert into knowledge_documents (tenant_id, source_id, external_id, content_type, path, link, title, mime, size, modified_at, etag, restricted, status, status_reason)
    select ${tenantId}, ${sourceId}, x.external_id, x.content_type, x.path, x.link, x.title, x.mime, x.size, x.modified_at, x.etag, x.restricted,
      case when x.content_type = 'document' then 'awaiting_content' else 'skipped' end,
      case when x.content_type = 'document' then null else 'content_type_unsupported' end
    from jsonb_to_recordset(${tx.json(rows as unknown as postgres.JSONValue)})
      as x(external_id text, content_type text, path text, link text, title text, mime text, size bigint, modified_at timestamptz, etag text, restricted boolean)
    on conflict (source_id, external_id) do update set
      content_type = excluded.content_type, path = excluded.path, link = excluded.link, title = excluded.title, mime = excluded.mime,
      size = excluded.size, modified_at = excluded.modified_at, restricted = excluded.restricted, etag = excluded.etag,
      status = case
        when excluded.content_type <> 'document' then 'skipped'
        when knowledge_documents.handling = 'skip' then knowledge_documents.status
        when knowledge_documents.etag is distinct from excluded.etag or knowledge_documents.status = 'awaiting_content' then 'awaiting_content'
        else knowledge_documents.status end,
      status_reason = case
        when excluded.content_type <> 'document' then 'content_type_unsupported'
        when knowledge_documents.handling = 'skip' then knowledge_documents.status_reason
        when knowledge_documents.etag is distinct from excluded.etag then null
        else knowledge_documents.status_reason end,
      updated_at = now()
    returning id, external_id, status, status_reason
  `;
}
