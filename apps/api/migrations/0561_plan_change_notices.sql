-- deploy: expand
alter table organisation_subscription_addons add column close_setup_ticket boolean not null default false;

create table organisation_plan_change_notices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id) on delete cascade,
  user_id uuid not null references users (id) on delete cascade,
  subscription_id uuid not null references organisation_subscriptions (id) on delete cascade,
  change_at timestamptz not null,
  addon text not null,
  retry_at timestamptz not null default now()
);
create index organisation_plan_change_notices_due on organisation_plan_change_notices (retry_at, id);
revoke all on organisation_plan_change_notices from academy_app;
