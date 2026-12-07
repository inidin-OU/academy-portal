
create table skills (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  key         text not null,
  name        text not null,
  created_at  timestamptz not null default now(),
  unique (tenant_id, key)
);

create table skill_prerequisites (
  tenant_id        uuid not null references tenants (id) on delete cascade,
  skill_id         uuid not null references skills (id) on delete cascade,
  prerequisite_id  uuid not null references skills (id) on delete cascade,
  primary key (skill_id, prerequisite_id),
  check (skill_id <> prerequisite_id)
);
create table mastery (
  tenant_id        uuid not null references tenants (id) on delete cascade,
  user_id          uuid not null references users (id) on delete cascade,
  skill_id         uuid not null references skills (id) on delete cascade,
  p_mastery        real not null,
  evidence_count   int not null default 0,
  stability        real,
  difficulty       real,
  last_review_at   timestamptz,
  due_at           timestamptz,
  updated_at       timestamptz not null default now(),
  primary key (user_id, skill_id)
);
create index mastery_due_idx on mastery (user_id, due_at);
create table mastery_evidence (
  id          bigint generated always as identity primary key,
  tenant_id   uuid not null references tenants (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  skill_id    uuid not null references skills (id) on delete cascade,
  source      text not null,
  correct     boolean not null,
  p_before    real not null,
  p_after     real not null,
  event_id    text,
  created_at  timestamptz not null default now()
);
create unique index mastery_evidence_event_idx on mastery_evidence (event_id, skill_id) where event_id is not null;

create table diagnostic_sessions (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants (id) on delete cascade,
  user_id       uuid not null references users (id) on delete cascade,
  course_id     uuid not null references courses (id) on delete cascade,
  state         jsonb not null,
  status        text not null default 'active' check (status in ('active', 'done')),
  created_at    timestamptz not null default now(),
  completed_at  timestamptz
);
create table video_watch (
  tenant_id           uuid not null references tenants (id) on delete cascade,
  user_id             uuid not null references users (id) on delete cascade,
  learning_object_id  uuid not null references learning_objects (id) on delete cascade,
  buckets             int[] not null default '{}',
  updated_at          timestamptz not null default now(),
  primary key (user_id, learning_object_id)
);
create table idempotency_keys (
  tenant_id    uuid not null references tenants (id) on delete cascade,
  user_id      uuid not null references users (id) on delete cascade,
  key          text not null,
  route        text not null,
  status_code  int not null,
  response     jsonb not null,
  created_at   timestamptz not null default now(),
  primary key (user_id, key)
);

do $$
declare t text;
begin
  foreach t in array array['skills', 'skill_prerequisites', 'mastery', 'mastery_evidence', 'diagnostic_sessions',
                           'video_watch', 'idempotency_keys'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;

grant usage on sequence mastery_evidence_id_seq to academy_app;
alter table practice_sets add column answered_at timestamptz;
insert into skills (tenant_id, key, name)
select distinct lo.tenant_id, tag, initcap(replace(replace(replace(tag, '.', ' '), '_', ' '), '-', ' '))
from learning_objects lo, unnest(lo.skill_tags) as tag
on conflict (tenant_id, key) do nothing;
