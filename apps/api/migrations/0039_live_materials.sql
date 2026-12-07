
create table live_session_materials (
  tenant_id   uuid not null references tenants (id) on delete cascade,
  session_id  uuid not null references live_sessions (id) on delete cascade,
  kind        text not null check (kind in ('presentation', 'video', 'whiteboard', 'item')),
  ref_id      uuid not null,
  position    integer not null,
  added_by    uuid references users (id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (session_id, kind, ref_id)
);
create index live_session_materials_ref_idx on live_session_materials (tenant_id, kind, ref_id);
alter table live_session_materials enable row level security;
create policy tenant_isolation on live_session_materials
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on live_session_materials to academy_app;
