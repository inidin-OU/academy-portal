create table portal_branding (
  tenant_id uuid primary key references tenants(id) on delete cascade,
  enabled boolean not null default false,
  title text not null default 'Academy',
  primary_color text not null default '#1a3865' check (primary_color ~ '^#[0-9a-f]{6}$'),
  welcome text not null default '',
  email_footer text not null default '',
  updated_at timestamptz not null default now()
);
create table portal_domains (
  tenant_id uuid primary key references tenants(id) on delete cascade,
  hostname text not null,
  proof text not null,
  requested boolean not null default false,
  status text not null default 'pending' check(status in ('pending','verified','ready','error','paused')),
  verified_at timestamptz,
  checked_at timestamptz,
  valid_until timestamptz,
  error text,
  updated_at timestamptz not null default now()
);
alter table portal_branding enable row level security;
alter table portal_domains enable row level security;
create policy tenant_isolation on portal_branding using(tenant_id = current_setting('app.tenant_id',true)::uuid);
create policy tenant_isolation on portal_domains using(tenant_id = current_setting('app.tenant_id',true)::uuid);
grant select,insert,update,delete on portal_branding,portal_domains to academy_app;

