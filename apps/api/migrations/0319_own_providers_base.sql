
alter table organisation_payments
  add column own_provider text not null default 'stripe' check (own_provider in ('stripe', 'mollie', 'viva', 'adyen'));
create table organisation_tax_rates (
  tenant_id  uuid not null references tenants (id) on delete cascade,
  country    text not null check (country = '*' or country ~ '^[A-Z]{2}$'),
  kind       text not null check (kind in ('*', 'course', 'live', 'mentoring')),
  rate_bps   integer not null check (rate_bps between 0 and 10000),
  note       text check (char_length(note) <= 300),
  primary key (tenant_id, country, kind)
);

alter table organisation_tax_rates enable row level security;
create policy tenant_isolation on organisation_tax_rates
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on organisation_tax_rates to academy_app;
