-- deploy: expand (ADR 0473)
alter table knowledge_document_chunks add column vector boolean not null default true;
