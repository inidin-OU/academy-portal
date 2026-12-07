create table organisation_plans (
  tenant_id uuid primary key references tenants (id) on delete cascade,
  plan text not null references pricing_plans (key),
  extra_packs integer not null default 0 check (extra_packs between 0 and 1000),
  until date,
  note text not null default '' check (length(note) <= 500),
  set_by uuid references accounts (id) on delete set null,
  set_at timestamptz not null default now()
);
create table organisation_subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references tenants (id) on delete set null,
  plan text not null references pricing_plans (key),
  interval text not null check (interval in ('month', 'year')),
  amount_cents integer not null check (amount_cents > 0),
  extra_packs integer not null default 0 check (extra_packs between 0 and 1000),
  extra_cents integer check (extra_cents > 0),
  currency text not null,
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
  started_at timestamptz,
  created_by uuid references accounts (id) on delete set null,
  created_at timestamptz not null default now(),
  synced_at timestamptz not null default now(),
  sync_error boolean not null default false
);
create index organisation_subscriptions_tenant_idx on organisation_subscriptions (tenant_id, created_at desc);
create index organisation_subscriptions_sweep_idx on organisation_subscriptions (synced_at) where status in ('pending', 'trialing', 'active', 'past_due');
create table organisation_usage (
  tenant_id uuid not null references tenants (id) on delete cascade,
  month date not null,
  active_learners integer not null default 0,
  media_bytes bigint not null default 0,
  knowledge_bytes bigint not null default 0,
  live_minutes integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, month)
);
create table organisation_usage_alerts (
  tenant_id uuid not null references tenants (id) on delete cascade,
  month date not null,
  metric text not null,
  level integer not null check (level in (80, 100)),
  sent_at timestamptz not null default now(),
  primary key (tenant_id, month, metric, level)
);
grant select on pricing_plans, organisation_plans, organisation_subscriptions to academy_app;
