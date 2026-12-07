
create extension if not exists btree_gist;

create table hubs (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants (id) on delete cascade,
  name         text not null,
  description  text not null default '',
  course_id    uuid references courses (id) on delete set null,
  created_by   uuid not null references users (id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table hub_members (
  tenant_id  uuid not null references tenants (id) on delete cascade,
  hub_id     uuid not null references hubs (id) on delete cascade,
  user_id    uuid not null references users (id) on delete cascade,
  role       text not null check (role in ('owner', 'editor', 'viewer')),
  added_at   timestamptz not null default now(),
  primary key (hub_id, user_id)
);
create index hub_members_user_idx on hub_members (user_id);
create table collab_docs (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  hub_id      uuid not null references hubs (id) on delete cascade,
  kind        text not null check (kind in ('doc', 'board', 'code')),
  language    text check (language in ('python', 'javascript')),
  title       text not null,
  snapshot    bytea,
  created_by  uuid not null references users (id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index collab_docs_hub_idx on collab_docs (hub_id);

create table collab_updates (
  id          bigint generated always as identity primary key,
  tenant_id   uuid not null references tenants (id) on delete cascade,
  doc_id      uuid not null references collab_docs (id) on delete cascade,
  data        bytea not null,
  created_at  timestamptz not null default now()
);
create index collab_updates_doc_idx on collab_updates (doc_id, id);
create table lab_runs (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references tenants (id) on delete cascade,
  user_id             uuid not null references users (id) on delete cascade,
  learning_object_id  uuid references learning_objects (id) on delete cascade,
  doc_id              uuid references collab_docs (id) on delete set null,
  mode                text not null check (mode in ('run', 'submit')),
  language            text not null check (language in ('python', 'javascript')),
  code                text not null,
  status              text not null default 'queued' check (status in ('queued', 'running', 'done', 'error')),
  attempts            int not null default 0,
  lease_until         timestamptz,
  result              jsonb,
  score               real,
  passed              boolean,
  created_at          timestamptz not null default now(),
  started_at          timestamptz,
  finished_at         timestamptz
);
create index lab_runs_queue_idx on lab_runs (created_at) where status in ('queued', 'running');
create index lab_runs_user_idx on lab_runs (user_id, created_at desc);

create table mentor_profiles (
  user_id     uuid primary key references users (id) on delete cascade,
  tenant_id   uuid not null references tenants (id) on delete cascade,
  headline    text not null default '',
  bio         text not null default '',
  expertise   text[] not null default '{}',
  active      boolean not null default true,
  updated_at  timestamptz not null default now()
);

create table mentor_slots (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants (id) on delete cascade,
  mentor_id  uuid not null references users (id) on delete cascade,
  during     tstzrange not null,
  exclude using gist (mentor_id with =, during with &&)
);

create table bookings (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references tenants (id) on delete cascade,
  slot_id          uuid not null references mentor_slots (id) on delete cascade,
  mentor_id        uuid not null references users (id) on delete cascade,
  learner_id       uuid not null references users (id) on delete cascade,
  topic            text not null,
  status           text not null default 'booked' check (status in ('booked', 'cancelled', 'completed')),
  live_session_id  uuid not null references live_sessions (id) on delete cascade,
  notes            jsonb,
  created_at       timestamptz not null default now(),
  cancelled_at     timestamptz
);
create unique index bookings_slot_live_idx on bookings (slot_id) where status <> 'cancelled';
create index bookings_learner_idx on bookings (learner_id);
create index bookings_mentor_idx on bookings (mentor_id);
alter table live_sessions add column invitees uuid[];

do $$
declare t text;
begin
  foreach t in array array['hubs', 'hub_members', 'collab_docs', 'collab_updates', 'lab_runs', 'mentor_profiles',
                           'mentor_slots', 'bookings'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;

grant usage on sequence collab_updates_id_seq to academy_app;
