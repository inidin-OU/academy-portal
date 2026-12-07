create table media_proxy_refs (
  key           text primary key check (key ~ '^[A-Za-z0-9_-]{43}$'),
  kind          text not null check (kind in ('image', 'audio')),
  url           text not null check (url ~ '^https?://' and length(url) <= 4000),
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz not null default now()
);
create index media_proxy_refs_used_idx on media_proxy_refs (last_used_at);
revoke all on media_proxy_refs from academy_app;
