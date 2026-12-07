-- deploy: expand (ADR 0515)
create table kit_job_knowledge (
  id              bigint generated always as identity primary key,
  job_id          uuid not null references kit_jobs (id) on delete cascade,
  tenant_id       uuid not null references tenants (id) on delete cascade,
  document_id     uuid references knowledge_documents (id) on delete set null,
  document_title  text not null,
  url             text not null,
  content_hash    text,
  chunk_ids       bigint[] not null default '{}',
  read_at         timestamptz not null default now(),
  unique (job_id, document_id)
);
create index kit_job_knowledge_job_idx on kit_job_knowledge (job_id);
create index kit_job_knowledge_document_idx on kit_job_knowledge (document_id);
alter table kit_job_knowledge enable row level security;
create policy tenant_isolation on kit_job_knowledge
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on kit_job_knowledge to academy_app;
grant usage on sequence kit_job_knowledge_id_seq to academy_app;
alter table courses add column kit_topic_id uuid references kit_topics (id) on delete set null;
