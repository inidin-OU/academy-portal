
create table user_voices (
  user_id        uuid not null references users (id) on delete cascade,
  tenant_id      uuid not null references tenants (id) on delete cascade,
  connection_id  uuid not null references ai_connections (id) on delete cascade,
  voice          text not null check (length(voice) between 1 and 200),
  updated_at     timestamptz not null default now(),
  primary key (user_id, connection_id)
);
create index user_voices_tenant_idx on user_voices (tenant_id);
alter table user_voices enable row level security;
create policy tenant_isolation on user_voices
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on user_voices to academy_app;
