create table platform_vouchers (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique check (code ~ '^[A-Z0-9-]{4,32}$'),
  percent_off       int check (percent_off between 1 and 100),
  amount_off_cents  int check (amount_off_cents > 0),
  currency          text check (currency ~ '^[a-z]{3}$'),
  applies_to        text not null default 'all' check (applies_to in ('all', 'premium', 'organisation_plan', 'course_request', 'point_pack')),
  account_id        uuid references accounts (id) on delete cascade,
  tenant_id         uuid references tenants (id) on delete cascade,
  duration          text not null default 'once' check (duration in ('once', 'months')),
  duration_months   int check (duration_months between 1 and 36),
  valid_until       timestamptz,
  max_redemptions   int check (max_redemptions > 0),
  note              text not null default '' check (length(note) <= 200),
  stripe_coupon_id  text,
  stripe_key_hint   text,
  created_by        uuid references accounts (id) on delete set null,
  created_at        timestamptz not null default now(),
  revoked_at        timestamptz,
  check ((percent_off is null) <> (amount_off_cents is null)),
  check ((amount_off_cents is null) = (currency is null)),
  check ((duration = 'months') = (duration_months is not null)),
  check (account_id is null or tenant_id is null)
);
create table platform_voucher_redemptions (
  id          uuid primary key default gen_random_uuid(),
  voucher_id  uuid not null references platform_vouchers (id) on delete cascade,
  kind        text not null check (kind in ('premium', 'organisation_plan', 'course_request', 'point_pack')),
  target_id   uuid not null,
  account_id  uuid references accounts (id) on delete set null,
  tenant_id   uuid references tenants (id) on delete cascade,
  way         text not null check (way in ('checkout', 'later')),
  discount_cents int,
  created_at  timestamptz not null default now()
);
create index platform_voucher_redemptions_voucher_idx on platform_voucher_redemptions (voucher_id);
create index platform_voucher_redemptions_target_idx on platform_voucher_redemptions (kind, target_id);
revoke all on platform_vouchers, platform_voucher_redemptions from academy_app;
