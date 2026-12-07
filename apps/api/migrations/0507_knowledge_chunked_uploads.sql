-- deploy: expand (ADR 0475)
create table knowledge_chunked_uploads (
  document_id  uuid primary key references knowledge_documents (id) on delete cascade,
  tenant_id    uuid not null references tenants (id) on delete cascade,
  node         text not null,
  path         text not null,
  name         text not null,
  size         bigint not null check (size > 0),
  sha256       text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  received     bigint not null default 0,
  expires_at   timestamptz not null default now() + interval '24 hours',
  created_at   timestamptz not null default now()
);
create index knowledge_chunked_uploads_expiry_idx on knowledge_chunked_uploads (node, expires_at);
alter table knowledge_chunked_uploads enable row level security;
create policy tenant_isolation on knowledge_chunked_uploads
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on knowledge_chunked_uploads to academy_app;
