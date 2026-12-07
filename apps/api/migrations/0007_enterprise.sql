create table audit_log (
  id          bigint generated always as identity primary key,
  tenant_id   uuid not null references tenants (id) on delete cascade,
  seq         bigint not null,
  actor_id    uuid,
  action      text not null,
  target      text,
  details     jsonb not null default '{}',
  created_at  timestamptz not null default now(),
  prev_hash   text not null,
  hash        text not null,
  unique (tenant_id, seq)
);

alter table users add column erased_at timestamptz;

alter table audit_log enable row level security;
create policy tenant_isolation on audit_log
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert on audit_log to academy_app;
grant usage on sequence audit_log_id_seq to academy_app;
create table tenant_keys (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references tenants (id) on delete cascade,
  version              int not null,
  provider             text not null check (provider in ('platform', 'external')),
  external_url         text,
  external_token       bytea,
  wrapped_key          bytea,
  status               text not null default 'active' check (status in ('active', 'retired', 'destroyed')),
  created_at           timestamptz not null default now(),
  retired_at           timestamptz,
  unique (tenant_id, version)
);
create unique index tenant_keys_one_active_idx on tenant_keys (tenant_id) where status = 'active';

alter table tenant_keys enable row level security;
create policy tenant_isolation on tenant_keys
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update on tenant_keys to academy_app;
alter table tenants add column region text not null default 'eu';
alter table tenants add column cell_id text not null default 'local-1';
create table lti_tool_keys (
  kid          text primary key,
  private_key  bytea not null,
  public_jwk   jsonb not null,
  created_at   timestamptz not null default now()
);
create table lti_platforms (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenants (id) on delete cascade,
  name            text not null,
  issuer          text not null,
  client_id       text not null,
  deployment_ids  text[] not null default '{}',
  auth_login_url  text not null,
  auth_token_url  text not null,
  jwks_url        text not null,
  created_at      timestamptz not null default now(),
  unique (issuer, client_id)
);
create table lti_users (
  tenant_id    uuid not null references tenants (id) on delete cascade,
  platform_id  uuid not null references lti_platforms (id) on delete cascade,
  sub          text not null,
  user_id      uuid not null references users (id) on delete cascade,
  primary key (platform_id, sub)
);
create table lti_grade_targets (
  tenant_id     uuid not null references tenants (id) on delete cascade,
  platform_id   uuid not null references lti_platforms (id) on delete cascade,
  user_id       uuid not null references users (id) on delete cascade,
  course_id     uuid not null references courses (id) on delete cascade,
  lti_sub       text not null,
  lineitem_url  text not null,
  last_score    real,
  updated_at    timestamptz not null default now(),
  primary key (platform_id, user_id, course_id)
);

do $$
declare t text;
begin
  foreach t in array array['lti_platforms', 'lti_users', 'lti_grade_targets'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
create table cmi5_packages (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  course_id   uuid not null references courses (id) on delete cascade,
  created_by  uuid not null references users (id),
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz
);
create table cmi5_actors (
  tenant_id   uuid not null references tenants (id) on delete cascade,
  home_page   text not null,
  name        text not null,
  user_id     uuid not null references users (id) on delete cascade,
  primary key (tenant_id, home_page, name)
);
create table cmi5_sessions (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references tenants (id) on delete cascade,
  package_id          uuid not null references cmi5_packages (id) on delete cascade,
  user_id             uuid not null references users (id) on delete cascade,
  learning_object_id  uuid not null references learning_objects (id) on delete cascade,
  activity_id         text not null,
  registration        text not null,
  actor               jsonb not null,
  endpoint            text not null,
  auth_token          bytea not null,
  launch_mode         text not null default 'Normal',
  return_url          text,
  status              text not null default 'initialized' check (status in ('initialized', 'completed', 'terminated')),
  created_at          timestamptz not null default now(),
  completed_at        timestamptz,
  terminated_at       timestamptz
);
create index cmi5_sessions_user_lo_idx on cmi5_sessions (user_id, learning_object_id);

do $$
declare t text;
begin
  foreach t in array array['cmi5_packages', 'cmi5_actors', 'cmi5_sessions'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
create table badge_issuer_keys (
  tenant_id    uuid primary key references tenants (id) on delete cascade,
  kid          text not null unique,
  private_key  bytea not null,
  public_jwk   jsonb not null,
  created_at   timestamptz not null default now()
);
create table badges (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  course_id   uuid not null references courses (id) on delete cascade,
  credential  jsonb not null,
  jwt         text not null,
  issued_at   timestamptz not null default now(),
  revoked_at  timestamptz,
  unique (user_id, course_id)
);

do $$
declare t text;
begin
  foreach t in array array['badge_issuer_keys', 'badges'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
create table skill_bkt_params (
  skill_id         uuid primary key references skills (id) on delete cascade,
  tenant_id        uuid not null references tenants (id) on delete cascade,
  p_init           real not null,
  p_learn          real not null,
  p_slip           real not null,
  p_guess          real not null,
  learners         int not null,
  observations     int not null,
  log_likelihood   double precision not null,
  baseline_ll      double precision not null,
  fitted_at        timestamptz not null default now()
);
alter table skill_bkt_params enable row level security;
create policy tenant_isolation on skill_bkt_params
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on skill_bkt_params to academy_app;
