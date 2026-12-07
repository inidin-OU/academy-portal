
create table commons_proxy (
  id                boolean primary key default true check (id),
  enabled           boolean not null default false,
  proxy_url         bytea,
  proxy_host        text,
  monthly_requests  int not null default 2000 check (monthly_requests between 1 and 1000000),
  updated_at        timestamptz not null default now(),
  updated_by        uuid
);

create table commons_proxy_uses (
  id      bigserial primary key,
  at      timestamptz not null default now(),
  host    text not null,
  url     text not null,
  reason  text not null,
  outcome text not null
);
create index commons_proxy_uses_at on commons_proxy_uses (at desc);

alter table commons_sources add column via_proxy boolean not null default false;
