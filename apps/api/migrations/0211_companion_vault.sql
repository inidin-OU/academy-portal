
create table person_keys (
  id           uuid primary key default gen_random_uuid(),
  owner_kind   text not null check (owner_kind in ('user', 'account')),
  owner_id     uuid not null,
  version      int not null,
  wrapped_key  bytea,
  status       text not null default 'active' check (status in ('active', 'retired', 'destroyed')),
  created_at   timestamptz not null default now(),
  retired_at   timestamptz,
  unique (owner_kind, owner_id, version)
);
create unique index person_keys_active_idx on person_keys (owner_kind, owner_id) where status = 'active';
create table person_key_audit (
  id          bigint generated always as identity primary key,
  owner_kind  text not null,
  owner_id    uuid not null,
  key_id      uuid not null,
  purpose     text not null,
  at          timestamptz not null default now()
);
create index person_key_audit_owner_idx on person_key_audit (owner_kind, owner_id, at desc);

alter table person_keys enable row level security;
alter table person_keys force row level security;
create policy person_owner on person_keys
  using (owner_kind = 'user' and owner_id = app_user_id())
  with check (owner_kind = 'user' and owner_id = app_user_id());
grant select, insert, update on person_keys to academy_app;

alter table person_key_audit enable row level security;
alter table person_key_audit force row level security;
create policy person_owner on person_key_audit
  using (owner_kind = 'user' and owner_id = app_user_id())
  with check (owner_kind = 'user' and owner_id = app_user_id());
grant select, insert on person_key_audit to academy_app;
grant usage on sequence person_key_audit_id_seq to academy_app;

alter table mentor_messages add column user_id uuid references users (id) on delete cascade;
update mentor_messages m set user_id = c.user_id from mentor_conversations c where c.id = m.conversation_id;
alter table mentor_messages alter column user_id set not null;
create index mentor_messages_user_idx on mentor_messages (user_id);

create table companion_stats (
  tenant_id   uuid not null references tenants (id) on delete cascade,
  day         date not null,
  answers     int not null default 0,
  grounded    int not null default 0,
  rated_up    int not null default 0,
  rated_down  int not null default 0,
  primary key (tenant_id, day)
);
insert into companion_stats (tenant_id, day, answers, grounded, rated_up, rated_down)
select tenant_id, (created_at at time zone 'utc')::date, count(*), count(*) filter (where grounded),
       count(*) filter (where feedback = 1), count(*) filter (where feedback = -1)
from mentor_messages where role = 'assistant' and created_at > now() - interval '30 days'
group by 1, 2;
alter table companion_stats enable row level security;
create policy tenant_isolation on companion_stats
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update on companion_stats to academy_app;
delete from outbox where type = 'mentor.answered';

create table companion_vault_pending (
  tenant_id  uuid not null references tenants (id) on delete cascade,
  user_id    uuid not null references users (id) on delete cascade,
  primary key (tenant_id, user_id)
);
insert into companion_vault_pending (tenant_id, user_id) select distinct tenant_id, user_id from mentor_conversations;

do $$
declare t text;
begin
  foreach t in array array['mentor_conversations', 'mentor_messages', 'bot_conversations'] loop
    execute format(
      'create policy companion_owner on %I as restrictive
         using (user_id = app_user_id())
         with check (user_id = app_user_id())',
      t);
    execute format('alter table %I force row level security', t);
  end loop;
end $$;
create function companion_erase(p_user uuid) returns int
  language plpgsql security definer set search_path = public as $$
declare
  prev text := current_setting('app.user_id', true);
  n int;
begin
  perform set_config('app.user_id', p_user::text, true);
  delete from mentor_conversations where user_id = p_user;
  get diagnostics n = row_count;
  update person_keys set status = 'destroyed', wrapped_key = null, retired_at = coalesce(retired_at, now())
    where owner_kind = 'user' and owner_id = p_user and status <> 'destroyed';
  perform set_config('app.user_id', coalesce(prev, ''), true);
  return n;
end $$;
grant execute on function companion_erase(uuid) to academy_app;
