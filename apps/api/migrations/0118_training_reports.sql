create table training_report_subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  user_id uuid not null,
  name text not null,
  report jsonb not null,
  cadence text not null check (cadence in ('weekly', 'monthly')),
  enabled boolean not null default true,
  version integer not null default 1,
  next_run_at timestamptz not null,
  last_sent_at timestamptz,
  last_error text check (last_error in ('delivery_failed', 'access_revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name),
  unique (tenant_id, id),
  foreign key (tenant_id, user_id) references users(tenant_id, id) on delete cascade
);
create index training_report_due_idx on training_report_subscriptions(next_run_at) where enabled;
create table training_report_deliveries (
  tenant_id uuid not null references tenants(id) on delete cascade,
  subscription_id uuid not null,
  scheduled_for timestamptz not null,
  claim_id uuid not null default gen_random_uuid(),
  claimed_until timestamptz not null,
  attempts integer not null default 1,
  sent_at timestamptz,
  primary key (subscription_id, scheduled_for),
  foreign key (tenant_id, subscription_id) references training_report_subscriptions(tenant_id, id) on delete cascade
);
alter table training_report_subscriptions enable row level security;
alter table training_report_deliveries enable row level security;
create policy report_subscription_owner on training_report_subscriptions
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
    and (user_id = nullif(current_setting('app.user_id', true), '')::uuid or current_setting('app.system', true) = 'on'));
create policy report_delivery_owner on training_report_deliveries
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
    and exists (select 1 from training_report_subscriptions s where s.id = subscription_id));
grant select, insert, update, delete on training_report_subscriptions, training_report_deliveries to academy_app;
