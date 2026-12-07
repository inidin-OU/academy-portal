alter table users
  add column job_title text,
  add column department text,
  add column location text,
  add column employee_number text,
  add column entry_date date,
  add column manager_id uuid,
  add column employment_source text not null default 'manual' check (employment_source in ('manual', 'scim', 'entra'));
alter table users add constraint users_tenant_id_id_unique unique (tenant_id, id);
alter table users add constraint users_manager_same_tenant foreign key (tenant_id, manager_id) references users (tenant_id, id);
alter table users add constraint users_manager_not_self check (manager_id is null or manager_id <> id);
create index users_manager_idx on users (tenant_id, manager_id) where manager_id is not null;
alter table teams add constraint teams_tenant_id_id_unique unique (tenant_id, id);

create table team_leads (
  tenant_id uuid not null references tenants (id) on delete cascade,
  team_id uuid not null,
  user_id uuid not null,
  kind text not null check (kind in ('lead', 'deputy')),
  primary key (team_id, user_id),
  foreign key (tenant_id, team_id) references teams (tenant_id, id) on delete cascade,
  foreign key (tenant_id, user_id) references users (tenant_id, id) on delete cascade
);
create index team_leads_user_idx on team_leads (tenant_id, user_id);
create table training_manager_notifications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id) on delete cascade,
  record_id uuid not null references training_records (id) on delete cascade,
  recipient_id uuid not null references users (id) on delete cascade,
  kind text not null check (kind in ('manual', 'lead', 'line')),
  bucket text not null default 'once',
  claimed_until timestamptz not null,
  sent_at timestamptz,
  unique (record_id, recipient_id, kind, bucket)
);
create table manager_digests (
  tenant_id uuid not null references tenants (id) on delete cascade,
  user_id uuid not null references users (id) on delete cascade,
  week date not null,
  claimed_until timestamptz not null,
  sent_at timestamptz,
  primary key (user_id, week)
);

do $$ declare t text; begin
  foreach t in array array['team_leads', 'training_manager_notifications', 'manager_digests'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
create function managed_training_users(actor uuid) returns table (user_id uuid)
language sql stable as $$
  with recursive line as (
    select u.id, array[u.id] as path, 0 as depth
    from users u where u.id = actor and not u.external and u.erased_at is null and u.suspended_at is null
      and u.tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
    union all
    select u.id, l.path || u.id, l.depth + 1
    from line l join users u on u.manager_id = l.id
    where not u.external and u.erased_at is null and u.suspended_at is null
      and u.tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
      and not u.id = any(l.path) and l.depth < 100
  ), visible as (
    select id from line where depth > 0
    union
    select m.user_id from line l join team_leads lead on lead.user_id = l.id
      join team_members m on m.team_id = lead.team_id and m.tenant_id = lead.tenant_id
  )
  select u.id from visible v join users u on u.id = v.id
  where u.id <> actor and not u.external and u.erased_at is null and u.suspended_at is null
    and u.tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid;
$$;
grant execute on function managed_training_users(uuid) to academy_app;
