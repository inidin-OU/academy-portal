alter table courses
  add column target_language text check (target_language ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  add column instruction_language text check (instruction_language ~ '^[a-z]{2}$'),
  add column cefr_level text check (cefr_level in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2'));
alter table kit_topics
  add column target_language text check (target_language ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  add column cefr text check (cefr in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2'));
create table lesson_audio (
  tenant_id   uuid not null references tenants (id) on delete cascade,
  hash        text not null,
  store_key   text not null,
  content_type text not null,
  heard       text,
  matches     boolean,
  created_at  timestamptz not null default now(),
  primary key (tenant_id, hash)
);
alter table lesson_audio enable row level security;
create policy tenant_isolation on lesson_audio using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on lesson_audio to academy_app;
create table speaking_recordings (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references tenants (id) on delete cascade,
  user_id            uuid not null references users (id) on delete cascade,
  learning_object_id uuid not null references learning_objects (id) on delete cascade,
  question_id        text not null check (length(question_id) between 1 and 100),
  audio              text not null,
  scores             jsonb,
  created_at         timestamptz not null default now()
);
create index speaking_recordings_mine on speaking_recordings (user_id, learning_object_id, question_id, created_at desc);
create index speaking_recordings_age on speaking_recordings (created_at);
alter table speaking_recordings enable row level security;
create policy person_owner on speaking_recordings
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and user_id = app_user_id())
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and user_id = app_user_id());
grant select, insert, update, delete on speaking_recordings to academy_app;
alter table users add column keep_speaking_recordings boolean not null default true;
alter table accounts add column voice_bonus_used_seconds numeric(12, 1) not null default 0;
alter table users add column voice_bonus_used_seconds numeric(12, 1) not null default 0;
alter table pro_decks add column language text check (language ~ '^[a-z]{2}(-[A-Z]{2})?$');
