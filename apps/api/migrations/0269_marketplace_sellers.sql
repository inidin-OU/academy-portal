create table marketplace_sellers (
  tenant_id              uuid primary key references tenants (id) on delete cascade,
  legal_name             text check (char_length(legal_name) <= 200),
  address_line1          text check (char_length(address_line1) <= 200),
  address_line2          text check (char_length(address_line2) <= 200),
  postal_code            text check (char_length(postal_code) <= 20),
  city                   text check (char_length(city) <= 100),
  country                text check (country ~ '^[A-Z]{2}$'),
  tax_number             text,
  tax_number_hint        text,
  vat_number             text check (char_length(vat_number) <= 30),
  registration_number    text check (char_length(registration_number) <= 50),
  iban                   text,
  iban_hint              text,
  vat_note               text check (char_length(vat_note) <= 500),
  self_billing_agreed_at timestamptz,
  self_billing_agreed_by uuid references users (id) on delete set null,
  updated_by             uuid references users (id) on delete set null,
  updated_at             timestamptz not null default now()
);
alter table marketplace_sellers enable row level security;
create policy tenant_isolation on marketplace_sellers
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on marketplace_sellers to academy_app;
alter table platform_marketplace add column seller_required text[] not null
  default array['legal_name', 'address', 'country', 'tax_number', 'iban']
  check (seller_required <@ array['legal_name', 'address', 'country', 'tax_number', 'vat_number', 'registration_number', 'iban']::text[]);
