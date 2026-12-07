create table language_profiles (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  language    text not null check (language ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  profile     jsonb not null,
  placed_at   timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, language)
);

alter table language_profiles enable row level security;
alter table language_profiles force row level security;
create policy tenant_isolation on language_profiles
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
create policy companion_owner on language_profiles as restrictive
  using (user_id = app_user_id())
  with check (user_id = app_user_id());
grant select, insert, update, delete on language_profiles to academy_app;
alter table courses drop constraint if exists courses_cefr_level_check;
alter table courses add constraint courses_cefr_level_check check (cefr_level in ('pre_a1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'));
