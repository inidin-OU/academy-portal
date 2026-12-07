
create table translation_documents (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references tenants (id) on delete cascade,
  filename           text not null,
  content_type       text not null,
  size_bytes         bigint not null,
  target             text not null,
  source             text,
  formality          text not null default 'default',
  deepl_id           text not null,
  deepl_key          text not null,
  status             text not null default 'translating' check (status in ('translating', 'done', 'failed')),
  seconds_remaining  int,
  billed_characters  int,
  result_key         text,
  error              text,
  created_by         uuid references users (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index translation_documents_tenant_idx on translation_documents (tenant_id, created_at desc);
alter table translation_documents enable row level security;
create policy tenant_isolation on translation_documents
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on translation_documents to academy_app;
