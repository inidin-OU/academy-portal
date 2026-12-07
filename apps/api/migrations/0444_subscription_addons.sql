create table organisation_subscription_addons (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references tenants (id) on delete set null,
  subscription_id uuid not null references organisation_subscriptions (id) on delete cascade,
  addon text not null references organisation_addons (key),
  status text not null check (status in ('requested', 'active', 'ending', 'ended')),
  unit_cents integer not null check (unit_cents > 0),
  interval text not null check (interval in ('month', 'year')),
  stripe_item_id text unique,
  lab_node_id uuid references lab_nodes (id) on delete set null,
  ticket_id uuid references support_tickets (id) on delete set null,
  created_by uuid references users (id) on delete set null,
  requested_at timestamptz not null default now(),
  active_from timestamptz,
  ends_at timestamptz,
  ended_at timestamptz
);
create index organisation_subscription_addons_tenant on organisation_subscription_addons (tenant_id, status);
create unique index organisation_subscription_addons_node on organisation_subscription_addons (lab_node_id) where status in ('active', 'ending');
