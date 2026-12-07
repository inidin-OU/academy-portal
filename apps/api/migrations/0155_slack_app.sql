create table platform_slack (
  id             boolean primary key default true check (id),
  client_id      text not null,
  client_secret  bytea not null,
  signing_secret bytea not null,
  updated_by     uuid references accounts (id) on delete set null,
  updated_at     timestamptz not null default now()
);

create table slack_installations (
  tenant_id     uuid primary key references tenants (id) on delete cascade,
  team_id       text not null unique,
  team_name     text not null,
  bot_user_id   text not null,
  bot_token     jsonb not null,
  scopes        text not null,
  installed_by  uuid references users (id) on delete set null,
  installed_at  timestamptz not null default now()
);
create table slack_members (
  tenant_id      uuid not null references tenants (id) on delete cascade,
  user_id        uuid not null references users (id) on delete cascade,
  slack_user_id  text not null,
  matched_at     timestamptz not null default now(),
  primary key (tenant_id, user_id)
);
create table delivery_settings (
  tenant_id        uuid primary key references tenants (id) on delete cascade,
  default_channel  text not null default 'email' check (default_channel in ('email', 'slack', 'teams'))
);
create table delivery_preferences (
  tenant_id  uuid not null references tenants (id) on delete cascade,
  user_id    uuid not null references users (id) on delete cascade,
  channel    text not null check (channel in ('email', 'slack', 'teams')),
  primary key (tenant_id, user_id)
);

do $$ declare t text; begin
  foreach t in array array['slack_installations', 'slack_members', 'delivery_settings', 'delivery_preferences'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
  end loop;
end $$;
grant select, insert, update, delete on slack_installations, slack_members, delivery_settings, delivery_preferences to academy_app;
