
alter table video_assets
  add column title text,
  add column kind text not null default 'video' check (kind in ('video', 'audio')),
  add column derived_from uuid references video_assets (id) on delete set null,
  add column edits jsonb,
  add column waveform_key text;

create index video_assets_library_idx on video_assets (tenant_id, created_at desc);
