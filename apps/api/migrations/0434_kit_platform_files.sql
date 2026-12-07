
alter table kit_sources add column kind text not null default 'web' check (kind in ('web', 'file'));
alter table kit_sources
  add column file_name     text,
  add column file_type     text,
  add column file_bytes    bigint,
  add column declaration   text,
  add column licence_proof text,
  add constraint kit_sources_file_fields check ((kind = 'file') = (file_name is not null)),
  add constraint kit_sources_file_proof check (origin is distinct from 'licensed_permanent' or kind <> 'file' or coalesce(licence_proof, '') <> '');
create table kit_source_texts (
  source_id   uuid primary key references kit_sources (id) on delete cascade,
  sealed      bytea not null,
  chars       int not null,
  expires_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index kit_source_texts_expiry on kit_source_texts (expires_at) where expires_at is not null;
alter table platform_jobs drop constraint platform_jobs_blob_check;
alter table platform_jobs add constraint platform_jobs_blob_check check (octet_length(blob) <= case when kind = 'kit_source_file' then 500 * 1024 * 1024 else 5 * 1024 * 1024 end);
