
create table premium_settings (
  id boolean primary key default true check (id),
  month_cents integer not null check (month_cents between 0 and 100000),
  year_cents integer check (year_cents between 0 and 1000000),
  currency text not null default 'eur' check (currency = 'eur'),
  trial_days integer not null default 0 check (trial_days between 0 and 60),
  terms_url text check (terms_url ~ '^https://'),
  updated_by uuid references accounts (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into premium_settings (month_cents, trial_days) values (0, 0);

create table premium_subscriptions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references accounts (id) on delete set null,
  interval text not null check (interval in ('month', 'year')),
  amount_cents integer not null check (amount_cents > 0),
  currency text not null,
  trial boolean not null default false,
  stripe_account text,
  stripe_live boolean not null default false,
  checkout_request jsonb not null default '{}'::jsonb,
  checkout_id text unique,
  checkout_url text,
  customer_id text,
  subscription_id text unique,
  status text not null default 'pending' check (status in ('pending', 'trialing', 'active', 'past_due', 'ended', 'expired')),
  subscription_status text,
  cancel_at_period_end boolean not null default false,
  period_end timestamptz,
  trial_end timestamptz,
  terms_url text not null,
  terms_accepted_at timestamptz not null,
  created_at timestamptz not null default now(),
  synced_at timestamptz not null default now(),
  sync_error boolean not null default false
);
create index premium_subscriptions_account_idx on premium_subscriptions (account_id, created_at desc);
create index premium_subscriptions_sweep_idx on premium_subscriptions (synced_at) where status in ('pending', 'trialing', 'active', 'past_due');
