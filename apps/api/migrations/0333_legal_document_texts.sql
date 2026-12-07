create table legal_document_texts (
  id               bigint generated always as identity primary key,
  termly_id        uuid not null,
  locale           text not null check (locale ~ '^[a-z]{2}(-[a-z]{2})?$'),
  locales          text[] not null default '{}',
  name             text not null check (length(name) between 1 and 300),
  document_version integer,
  released_at      timestamptz,
  html             text not null check (length(html) between 1 and 2000000),
  content_hash     text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  fetched_at       timestamptz not null default now(),
  checked_at       timestamptz not null default now(),
  unique (termly_id, content_hash)
);
create index legal_document_texts_newest on legal_document_texts (termly_id, checked_at desc);
alter table legal_documents
  add column checked_at  timestamptz,
  add column check_error text check (length(check_error) <= 500);

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'academy_admin_core') then
    grant select, insert, update on legal_document_texts to academy_admin_core;
    grant select, insert, update, delete on legal_documents to academy_admin_core;
  end if;
end $$;
