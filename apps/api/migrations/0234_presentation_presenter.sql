
create table presentation_presenters (
  presentation_id  uuid primary key references presentations (id) on delete cascade,
  tenant_id        uuid not null references tenants (id) on delete cascade,
  context_id       text,
  context_hash     text,
  updated_at       timestamptz not null default now()
);
alter table presentation_presenters enable row level security;
create policy tenant_isolation on presentation_presenters
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on presentation_presenters to academy_app;

create table presentation_presenter_sessions (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references tenants (id) on delete cascade,
  presentation_id  uuid not null references presentations (id) on delete cascade,
  user_id          uuid not null references users (id) on delete cascade,
  external_id      text not null,
  max_seconds      int not null,
  started_at       timestamptz not null default now(),
  ended_at         timestamptz,
  seconds          int
);
create index presentation_presenter_sessions_user_idx on presentation_presenter_sessions (tenant_id, user_id, presentation_id, started_at desc);
alter table presentation_presenter_sessions enable row level security;
create policy tenant_isolation on presentation_presenter_sessions
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on presentation_presenter_sessions to academy_app;
