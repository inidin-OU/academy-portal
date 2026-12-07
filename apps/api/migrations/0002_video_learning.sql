
create table video_assets (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references tenants (id) on delete cascade,
  learning_object_id uuid references learning_objects (id) on delete set null,
  status             text not null default 'uploading'
                     check (status in ('uploading', 'queued', 'processing', 'ready', 'failed')),
  original_filename  text not null,
  content_type       text not null,
  size_bytes         bigint not null check (size_bytes > 0),
  language           text not null default 'en',
  source_key         text,
  captions_key       text,
  hls_key            text,
  thumbnail_key      text,
  duration_ms        int,
  width              int,
  height             int,
  error              text,
  created_by         uuid not null references users (id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  ready_at           timestamptz
);
create index video_assets_lo_idx on video_assets (learning_object_id);
create table transcript_segments (
  id              bigint generated always as identity primary key,
  tenant_id       uuid not null references tenants (id) on delete cascade,
  video_asset_id  uuid not null references video_assets (id) on delete cascade,
  seq             int not null,
  start_ms        int not null,
  end_ms          int not null,
  text            text not null,
  lang            regconfig not null default 'simple',
  tsv             tsvector generated always as (to_tsvector(lang, text)) stored,
  unique (video_asset_id, seq)
);
create index transcript_segments_tsv_idx on transcript_segments using gin (tsv);

create table chapters (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenants (id) on delete cascade,
  video_asset_id  uuid not null references video_assets (id) on delete cascade,
  position        int not null,
  start_ms        int not null,
  end_ms          int not null,
  title           text not null,
  unique (video_asset_id, position)
);
create table media_jobs (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenants (id) on delete cascade,
  video_asset_id  uuid not null references video_assets (id) on delete cascade,
  status          text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  from_step       text not null default 'probe',
  completed_steps text[] not null default '{}',
  attempts        int not null default 0,
  max_attempts    int not null default 3,
  run_after       timestamptz not null default now(),
  locked_until    timestamptz,
  last_error      text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index media_jobs_claim_idx on media_jobs (run_after) where status in ('queued', 'running');

create table lo_progress (
  tenant_id           uuid not null references tenants (id) on delete cascade,
  user_id             uuid not null references users (id) on delete cascade,
  learning_object_id  uuid not null references learning_objects (id) on delete cascade,
  status              text not null default 'in_progress' check (status in ('in_progress', 'completed')),
  position_ms         int not null default 0,
  completed_at        timestamptz,
  updated_at          timestamptz not null default now(),
  primary key (user_id, learning_object_id)
);

create table quiz_attempts (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references tenants (id) on delete cascade,
  user_id             uuid not null references users (id) on delete cascade,
  learning_object_id  uuid not null references learning_objects (id) on delete cascade,
  kind                text not null check (kind in ('quiz', 'checkpoint')),
  checkpoint_id       text,
  answers             jsonb not null,
  score               numeric(5, 4) not null,
  passed              boolean not null,
  created_at          timestamptz not null default now()
);
create index quiz_attempts_user_lo_idx on quiz_attempts (user_id, learning_object_id);
create table xapi_statements (
  id           uuid primary key,
  tenant_id    uuid not null references tenants (id) on delete cascade,
  user_id      uuid not null references users (id) on delete cascade,
  verb         text not null,
  object_id    text not null,
  statement    jsonb not null,
  stored_at    timestamptz not null default now()
);
create index xapi_statements_object_idx on xapi_statements (tenant_id, object_id, stored_at desc);
create index xapi_statements_user_idx on xapi_statements (user_id, stored_at desc);

do $$
declare t text;
begin
  foreach t in array array['video_assets', 'transcript_segments', 'chapters', 'media_jobs',
                           'lo_progress', 'quiz_attempts', 'xapi_statements'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;

grant usage on sequence transcript_segments_id_seq to academy_app;
