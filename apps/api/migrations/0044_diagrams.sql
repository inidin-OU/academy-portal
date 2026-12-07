
create table diagrams (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  title       text not null check (length(title) between 1 and 200),
  type        text not null check (type in ('mindmap', 'flow', 'org', 'concept')),
  doc         jsonb not null default '{"nodes": [], "edges": []}',
  created_by  uuid references users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index diagrams_tenant_idx on diagrams (tenant_id, updated_at desc);
alter table diagrams enable row level security;
create policy tenant_isolation on diagrams
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on diagrams to academy_app;
