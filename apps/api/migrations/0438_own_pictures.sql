create table knowledge_document_pictures (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants (id) on delete cascade,
  document_id  uuid not null references knowledge_documents (id) on delete cascade,
  seq          int not null,
  kind         text not null,
  alt          text not null,
  sha256       text not null,
  width        int not null,
  height       int not null,
  storage_key  text not null,
  data_key     text not null,
  created_at   timestamptz not null default now(),
  unique (document_id, seq)
);
create index knowledge_document_pictures_tenant on knowledge_document_pictures (tenant_id);
alter table knowledge_document_pictures enable row level security;
create policy tenant_isolation on knowledge_document_pictures
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on knowledge_document_pictures to academy_app;
