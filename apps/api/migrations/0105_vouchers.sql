
create table vouchers (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references tenants (id) on delete cascade,
  code             text not null check (code ~ '^[A-Z0-9-]{4,32}$'),
  user_id          uuid references users (id) on delete cascade,
  percent_off      int check (percent_off between 1 and 100),
  amount_off_cents int check (amount_off_cents > 0),
  currency         text check (currency ~ '^[a-z]{3}$'),
  applies_to       text not null default 'all' check (applies_to in ('all', 'course', 'live', 'mentoring')),
  item_id          uuid,
  valid_until      timestamptz,
  max_redemptions  int check (max_redemptions > 0),
  note             text not null default '' check (length(note) <= 200),
  stripe_coupon_id text,
  stripe_key_hint  text,
  created_by       uuid references users (id) on delete set null,
  created_at       timestamptz not null default now(),
  revoked_at       timestamptz,
  check ((percent_off is null) <> (amount_off_cents is null)),
  check ((amount_off_cents is null) = (currency is null)),
  check (item_id is null or applies_to <> 'all'),
  unique (tenant_id, code)
);
create index vouchers_user_idx on vouchers (user_id) where user_id is not null;

alter table vouchers enable row level security;
create policy tenant_isolation on vouchers
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on vouchers to academy_app;

alter table orders add column voucher_id uuid references vouchers (id) on delete set null;
create index orders_voucher_idx on orders (voucher_id) where voucher_id is not null;
