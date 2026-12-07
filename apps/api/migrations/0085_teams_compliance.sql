
create table teams (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenants (id) on delete cascade,
  name           text not null,
  description    text not null default '',
  source         text not null default 'manual' check (source in ('manual', 'entra')),
  connection_id  uuid references sso_connections (id) on delete set null,
  external_id    text,
  grants_role    text check (grants_role in ('org_admin', 'trainer', 'mentor', 'mentee', 'student')),
  synced_at      timestamptz,
  sync_error     text,
  created_by     uuid references users (id) on delete set null,
  created_at     timestamptz not null default now(),
  unique (tenant_id, name),
  check ((source = 'entra') = (external_id is not null))
);
create unique index teams_external_idx on teams (connection_id, external_id) where external_id is not null;

create table team_members (
  tenant_id  uuid not null references tenants (id) on delete cascade,
  team_id    uuid not null references teams (id) on delete cascade,
  user_id    uuid not null references users (id) on delete cascade,
  source     text not null default 'manual' check (source in ('manual', 'sync')),
  added_at   timestamptz not null default now(),
  primary key (team_id, user_id)
);
create index team_members_user_idx on team_members (user_id);
create table team_role_grants (
  tenant_id  uuid not null references tenants (id) on delete cascade,
  team_id    uuid not null references teams (id) on delete cascade,
  user_id    uuid not null references users (id) on delete cascade,
  role       text not null,
  primary key (team_id, user_id, role)
);
create index team_role_grants_user_idx on team_role_grants (user_id);

create table training_requirements (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants (id) on delete cascade,
  team_id       uuid not null references teams (id) on delete cascade,
  course_id     uuid not null references courses (id) on delete cascade,
  kind          text not null check (kind in ('mandatory', 'optional')),
  due_days      int not null default 30 check (due_days between 1 and 730),
  recur_months  int check (recur_months between 1 and 120),
  renew_days    int not null default 30 check (renew_days between 1 and 365),
  created_by    uuid references users (id) on delete set null,
  created_at    timestamptz not null default now(),
  archived_at   timestamptz
);
create unique index training_requirements_team_course_idx on training_requirements (team_id, course_id) where archived_at is null;
create index training_requirements_course_idx on training_requirements (course_id);

create table training_records (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references tenants (id) on delete cascade,
  requirement_id   uuid not null references training_requirements (id) on delete cascade,
  user_id          uuid not null references users (id) on delete cascade,
  status           text not null default 'open' check (status in ('open', 'completed', 'dropped')),
  opened_at        timestamptz not null default now(),
  due_at           timestamptz not null,
  completed_at     timestamptz,
  score            numeric(5, 4),
  passed           boolean,
  valid_until      timestamptz,
  dropped_at       timestamptz,
  assigned_mail_at timestamptz,
  reminder_stage   smallint not null default 0,
  overdue_mail_at  timestamptz
);
create unique index training_records_open_idx on training_records (requirement_id, user_id) where status = 'open';
create index training_records_user_idx on training_records (user_id, requirement_id, opened_at desc);
create table compliance_digests (
  tenant_id  uuid primary key references tenants (id) on delete cascade,
  sent_at    timestamptz not null
);

do $$
declare t text;
begin
  foreach t in array array['teams', 'team_members', 'team_role_grants', 'training_requirements', 'training_records', 'compliance_digests'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
create or replace function course_access(p_course uuid, p_user uuid) returns boolean
language sql stable as $$
  select exists (
    select 1 from courses c
    where c.id = p_course and c.status = 'published' and (
      (c.access = 'organisation' and c.price_cents is null and exists (select 1 from users u where u.id = p_user and not u.external))
      or exists (select 1 from course_enrollments e where e.course_id = c.id and e.user_id = p_user and e.status = 'active')
      or exists (
        select 1 from course_class_assignments a join class_members m on m.class_id = a.class_id
        where a.course_id = c.id and m.user_id = p_user
      )
      or exists (
        select 1 from training_requirements r join team_members m on m.team_id = r.team_id
        where r.course_id = c.id and r.archived_at is null and m.user_id = p_user
      )
    )
  )
$$;
