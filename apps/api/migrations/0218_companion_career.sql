create table companion_career (
  user_id         uuid primary key references users (id) on delete cascade,
  tenant_id       uuid not null references tenants (id) on delete cascade,
  target_profile  text,  -- the job profile's id, sealed under the person's key
  updated_at      timestamptz not null default now()
);
alter table companion_career enable row level security;
alter table companion_career force row level security;
create policy tenant_isolation on companion_career
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
create policy companion_owner on companion_career as restrictive
  using (user_id = app_user_id())
  with check (user_id = app_user_id());
grant select, insert, update, delete on companion_career to academy_app;
alter table companion_wishes add column demand_key text, add column demand_month date;
create table org_demand_signals (
  tenant_id  uuid not null references tenants (id) on delete cascade,
  topic_key  text not null,
  label      text not null,
  month      date not null,
  count      int not null default 0 check (count >= 0),
  primary key (tenant_id, topic_key, month)
);
alter table org_demand_signals enable row level security;
create policy tenant_isolation on org_demand_signals
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update on org_demand_signals to academy_app;
alter table skills add column esco_uri text, add column esco_label text;
create or replace function companion_erase(p_user uuid) returns int
  language plpgsql security definer set search_path = public as $$
declare
  prev text := current_setting('app.user_id', true);
  n int;
begin
  perform set_config('app.user_id', p_user::text, true);
  delete from companion_career where user_id = p_user;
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
