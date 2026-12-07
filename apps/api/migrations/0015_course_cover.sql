alter table courses
  add column cover_key text,
  add column preview_video_id uuid references video_assets (id) on delete set null;
