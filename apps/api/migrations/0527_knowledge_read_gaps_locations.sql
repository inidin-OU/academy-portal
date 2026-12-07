-- deploy: expand (ADR 0511)
alter table knowledge_documents add column if not exists read_gaps jsonb;
alter table knowledge_document_chunks add column if not exists location jsonb;
