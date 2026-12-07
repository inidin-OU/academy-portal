
create table platform_proxies (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (length(name) between 1 and 80),
  enabled           boolean not null default true,
  proxy_url         bytea not null,
  proxy_host        text not null,
  monthly_requests  int not null default 2000 check (monthly_requests between 1 and 1000000),
  position          int not null default 0,
  updated_at        timestamptz not null default now(),
  updated_by        uuid
);
create table platform_proxy_settings (
  id          boolean primary key default true check (id),
  areas       text[] not null default '{commons}' check (areas <@ array['commons', 'materials', 'previews']),
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);

insert into platform_proxies (name, enabled, proxy_url, proxy_host, monthly_requests, position, updated_at, updated_by)
  select 'Proxy', enabled, proxy_url, proxy_host, monthly_requests, 1, updated_at, updated_by from commons_proxy where proxy_url is not null;
insert into platform_proxy_settings (areas) values ('{commons}');

alter table commons_proxy_uses rename to platform_proxy_uses;
alter index commons_proxy_uses_at rename to platform_proxy_uses_at;
alter table platform_proxy_uses
  add column proxy_id uuid references platform_proxies (id) on delete set null,
  add column area text not null default 'commons' check (area in ('commons', 'materials', 'previews'));
update platform_proxy_uses set proxy_id = (select id from platform_proxies order by position limit 1);
create index platform_proxy_uses_proxy on platform_proxy_uses (proxy_id, at);

drop table commons_proxy;
