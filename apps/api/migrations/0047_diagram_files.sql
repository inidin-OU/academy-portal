
create table diagram_files (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants (id) on delete cascade,
  diagram_id    uuid not null references diagrams (id) on delete cascade,
  filename      text not null check (length(filename) between 1 and 255),
  content_type  text not null,
  size_bytes    bigint not null,
  storage_key   text not null,
  created_by    uuid references users (id) on delete set null,
  created_at    timestamptz not null default now()
);
create index diagram_files_diagram_idx on diagram_files (diagram_id, created_at);
alter table diagram_files enable row level security;
create policy tenant_isolation on diagram_files
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on diagram_files to academy_app;
