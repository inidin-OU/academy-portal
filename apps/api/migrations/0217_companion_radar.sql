
create table companion_notices (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  kind        text not null check (kind in ('course', 'path_reminder', 'course_ready')),
  course_id   uuid references courses (id) on delete cascade,
  wish_id     uuid references companion_wishes (id) on delete cascade,
  text        text not null,  -- sealed under the person's key
  created_at  timestamptz not null default now(),
  read_at     timestamptz,
  dismissed_at timestamptz
);
create index companion_notices_user_idx on companion_notices (user_id, created_at desc);
create unique index companion_notices_course_idx on companion_notices (user_id, course_id) where kind = 'course';

alter table companion_notices enable row level security;
alter table companion_notices force row level security;
create policy tenant_isolation on companion_notices
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
create policy companion_owner on companion_notices as restrictive
  using (user_id = app_user_id())
  with check (user_id = app_user_id());
grant select, insert, update, delete on companion_notices to academy_app;
alter table companion_wishes add column radar boolean not null default true;
alter table companion_settings add column notify_email boolean not null default true;
alter table companion_settings add column notified_at timestamptz;
create table companion_watchers (
  tenant_id  uuid not null references tenants (id) on delete cascade,
  user_id    uuid not null references users (id) on delete cascade,
  since      timestamptz not null default now(),
  primary key (tenant_id, user_id)
);
alter table companion_watchers enable row level security;
create policy tenant_isolation on companion_watchers
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, delete on companion_watchers to academy_app;
insert into companion_watchers (tenant_id, user_id) select distinct tenant_id, user_id from companion_wishes where status <> 'dropped' on conflict do nothing;
insert into companion_watchers (tenant_id, user_id) select distinct tenant_id, user_id from companion_path_steps on conflict do nothing;
alter table companion_jobs drop constraint companion_jobs_kind_check;
alter table companion_jobs add constraint companion_jobs_kind_check check (kind in ('summary', 'retention', 'mail'));
create table companion_radar_state (
  id          boolean primary key default true check (id),
  scanned_to  timestamptz not null default now()
);
insert into companion_radar_state default values;
create or replace function companion_erase(p_user uuid) returns int
  language plpgsql security definer set search_path = public as $$
declare
  prev text := current_setting('app.user_id', true);
  n int;
begin
  perform set_config('app.user_id', p_user::text, true);
  delete from companion_notices where user_id = p_user;
  delete from companion_watchers where user_id = p_user;
  delete from companion_path_steps where user_id = p_user;
  delete from companion_placements where user_id = p_user;
  delete from companion_wishes where user_id = p_user;
  delete from companion_memories where user_id = p_user;
  delete from companion_settings where user_id = p_user;
  delete from companion_jobs where user_id = p_user;
  delete from mentor_conversations where user_id = p_user;
  get diagnostics n = row_count;
  update person_keys set status = 'destroyed', wrapped_key = null, retired_at = coalesce(retired_at, now())
    where owner_kind = 'user' and owner_id = p_user and status <> 'destroyed';
  perform set_config('app.user_id', coalesce(prev, ''), true);
  return n;
end $$;
