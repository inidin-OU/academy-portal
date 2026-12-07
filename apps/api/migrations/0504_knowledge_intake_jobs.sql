-- deploy: expand (ADR 0472)
create table knowledge_intake_jobs (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants (id) on delete cascade,
  document_id   uuid not null unique references knowledge_documents (id) on delete cascade,
  node          text not null,
  path          text not null,
  name          text not null,
  status        text not null default 'queued' check (status in ('queued', 'running')),
  attempts      integer not null default 0,
  locked_until  timestamptz,
  run_after     timestamptz not null default now(),
  checkpoint    jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index knowledge_intake_jobs_due_idx on knowledge_intake_jobs (node, run_after);
create index knowledge_intake_jobs_tenant_idx on knowledge_intake_jobs (tenant_id) where status = 'running';
alter table knowledge_intake_jobs enable row level security;
create policy tenant_isolation on knowledge_intake_jobs
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on knowledge_intake_jobs to academy_app;
alter table knowledge_documents
  add column progress jsonb,
  add column cut_reason text check (cut_reason in ('limit_storage', 'limit_rows', 'limit_pages')),
  add column intake_token uuid;
