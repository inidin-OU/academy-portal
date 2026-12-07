alter table tenants add column knowledge_allowed boolean not null default false;
update tenants set knowledge_allowed = true where knowledge_sources;
alter table tenants
  add column knowledge_max_documents int check (knowledge_max_documents > 0),
  add column knowledge_max_storage_mb int check (knowledge_max_storage_mb > 0),
  add column knowledge_max_file_reads int check (knowledge_max_file_reads > 0);
alter table knowledge_documents add column stored_bytes bigint not null default 0;
update knowledge_documents d set stored_bytes = coalesce((
  select sum(octet_length(c.text) + octet_length(c.heading)) from knowledge_document_chunks c where c.document_id = d.id
), 0);
create table knowledge_file_reads (
  tenant_id  uuid not null references tenants (id) on delete cascade,
  day        date not null,
  files      int not null default 0,
  primary key (tenant_id, day)
);
alter table knowledge_file_reads enable row level security;
create policy tenant_isolation on knowledge_file_reads
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on knowledge_file_reads to academy_app;
