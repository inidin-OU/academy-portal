create table marketplace_tax_rates (
  country   text not null check (country = '*' or country ~ '^[A-Z]{2}$'),
  kind      text not null check (kind in ('*', 'course', 'live', 'mentoring', 'commission')),
  rate_bps  integer not null check (rate_bps between 0 and 10000),
  note      text check (char_length(note) <= 300),
  primary key (country, kind)
);

alter table platform_marketplace
  add column invoicing text not null default 'stripe' check (invoicing in ('stripe', 'academy')),
  add column issuer_name text check (char_length(issuer_name) <= 200),
  add column issuer_address text check (char_length(issuer_address) <= 500),
  add column issuer_vat_number text check (char_length(issuer_vat_number) <= 30),
  add column issuer_registration text check (char_length(issuer_registration) <= 50);
alter table marketplace_sellers add column charges_vat boolean not null default true;
create table marketplace_invoices (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null unique references orders (id) on delete cascade,
  tenant_id      uuid not null references tenants (id) on delete cascade,
  seller         text not null check (seller in ('organisation', 'platform')),
  number         text not null unique,
  buyer_name     text,
  buyer_email    text,
  buyer_address  text,
  buyer_country  text,
  buyer_vat_id   text,
  gross_cents    integer not null,
  tax_cents      integer not null,
  rate_bps       integer not null,
  currency       text not null,
  note           text,
  issued_at      timestamptz not null default now()
);
revoke all on marketplace_invoices from academy_app;
create table marketplace_commission_invoices (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants (id) on delete cascade,
  month        date not null,
  number       text not null unique,
  gross_cents  integer not null,
  tax_cents    integer not null,
  rate_bps     integer not null,
  currency     text not null,
  note         text,
  issued_at    timestamptz not null default now(),
  unique (tenant_id, month)
);
revoke all on marketplace_tax_rates, marketplace_commission_invoices from academy_app;
create table marketplace_invoice_numbers (
  scope  text not null,
  year   integer not null,
  last   integer not null default 0,
  primary key (scope, year)
);
revoke all on marketplace_invoice_numbers from academy_app;
