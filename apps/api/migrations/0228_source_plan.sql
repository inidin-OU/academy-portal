
alter table commons_sources
  add column kind text check (kind in ('law', 'standard', 'authority', 'vendor', 'textbook', 'reference', 'article', 'blog')),
  add column refresh_days integer check (refresh_days between 1 and 365),
  add column next_check_at timestamptz,
  add column changed_at timestamptz;
create index commons_sources_due_idx on commons_sources (next_check_at) where status = 'ok';

alter table commons_trust_list
  add column kind text check (kind in ('law', 'standard', 'authority', 'vendor', 'textbook', 'reference', 'article', 'blog')),
  add column refresh_days integer check (refresh_days between 1 and 365),
  add column languages text[];
create table commons_source_suggestions (
  host        text primary key,
  url         text not null,
  domain      text not null,
  kind        text not null,
  seen        integer not null default 1,
  status      text not null default 'open' check (status in ('open', 'listed', 'rejected')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
update commons_sources set next_check_at = coalesce(fetched_at, now()) + interval '30 days' where status = 'ok';
