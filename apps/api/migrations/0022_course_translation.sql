
create table video_caption_tracks (
  video_asset_id  uuid not null references video_assets (id) on delete cascade,
  tenant_id       uuid not null references tenants (id) on delete cascade,
  language        text not null,
  segments        jsonb not null,
  created_by      uuid references users (id) on delete set null,
  created_at      timestamptz not null default now(),
  primary key (video_asset_id, language)
);
alter table video_caption_tracks enable row level security;
create policy tenant_isolation on video_caption_tracks
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on video_caption_tracks to academy_app;

create table course_translations (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references tenants (id) on delete cascade,
  source_course_id  uuid not null references courses (id) on delete cascade,
  target_course_id  uuid references courses (id) on delete set null,
  target            text not null,
  source            text,
  formality         text not null default 'default',
  status            text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  error             text,
  attempts          int not null default 0,
  run_after         timestamptz not null default now(),
  locked_until      timestamptz,
  created_by        uuid references users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index course_translations_due_idx on course_translations (run_after) where status in ('queued', 'running');
create index course_translations_source_idx on course_translations (source_course_id, created_at desc);
alter table course_translations enable row level security;
create policy tenant_isolation on course_translations
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on course_translations to academy_app;
