-- deploy: expand

create table audio_episodes (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid references tenants (id) on delete cascade,
  key          text not null,
  style        text not null check (style in ('read', 'narrated', 'dialog', 'notice')),
  language     text not null check (language ~ '^[a-z]{2}$'),
  script       jsonb not null check (jsonb_typeof(script) = 'object'),
  checked      text not null default 'not_needed' check (checked in ('not_needed', 'passed', 'read_instead')),
  store_key    text,
  content_type text not null default 'audio/mpeg',
  bytes        int,
  duration_ms  int,
  characters   int not null default 0,
  cost_eur     numeric(10, 4),
  spoken_by    text,
  created_at   timestamptz not null default now()
);
create unique index audio_episodes_key_idx on audio_episodes (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), key);
alter table audio_episodes enable row level security;
create policy tenant_isolation on audio_episodes
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update on audio_episodes to academy_app;
create table course_audio_items (
  course_id           uuid not null references courses (id) on delete cascade,
  style               text not null check (style in ('read', 'narrated', 'dialog')),
  position            int not null check (position >= 0),
  learning_object_id  uuid references learning_objects (id) on delete cascade,
  episode_id          uuid not null references audio_episodes (id) on delete restrict,
  title               text not null,
  primary key (course_id, style, position)
);
create index course_audio_items_episode_idx on course_audio_items (episode_id);
grant select on course_audio_items to academy_app;
create table course_audio_requests (
  course_id     uuid not null references courses (id) on delete cascade,
  style         text not null check (style in ('read', 'narrated', 'dialog')),
  tenant_id     uuid not null references tenants (id) on delete cascade,
  requested_by  uuid references users (id) on delete set null,
  status        text not null default 'ordered' check (status in ('ordered', 'ready', 'failed')),
  error         text,
  created_at    timestamptz not null default now(),
  ready_at      timestamptz,
  primary key (course_id, style)
);
alter table course_audio_requests enable row level security;
create policy tenant_isolation on course_audio_requests
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update on course_audio_requests to academy_app;
alter table lo_progress add column heard_at timestamptz;
update course_features set published = false, updated_at = now() where key in ('read_aloud', 'audio_narrated', 'audio_dialog') and not published;
