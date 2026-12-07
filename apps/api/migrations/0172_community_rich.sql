
alter table community_posts
  add column format text not null default 'markdown' check (format in ('markdown', 'rich')),
  add column doc jsonb;
create table community_files (
  id          uuid primary key default gen_random_uuid(),
  area_id     uuid not null references community_areas (id) on delete cascade,
  uploader_id uuid references accounts (id) on delete set null,
  post_id     uuid references community_posts (id) on delete cascade,
  object_key  text not null unique,
  filename    text not null check (length(filename) between 1 and 255),
  mime        text not null,
  bytes       bigint not null check (bytes > 0),
  sha256      text,
  image       boolean not null default false,
  state       text not null default 'pending' check (state in ('pending', 'ready')),
  created_at  timestamptz not null default now()
);
create index community_files_post_idx on community_files (post_id);
create index community_files_unsent_idx on community_files (created_at) where post_id is null;
create table community_file_cleanup (
  object_key text primary key,
  queued_at  timestamptz not null default now()
);
create function community_file_gone() returns trigger language plpgsql as $$
begin
  insert into community_file_cleanup (object_key) values (old.object_key) on conflict do nothing;
  return null;
end $$;
create trigger community_file_gone after delete on community_files for each row execute function community_file_gone();
