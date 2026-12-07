
alter table premium_subscriptions
  add column then_month_cents integer check (then_month_cents > 0),
  add column schedule_id text,
  add column started_at timestamptz,
  drop constraint premium_subscriptions_status_check,
  add constraint premium_subscriptions_status_check check (status in ('pending', 'trialing', 'active', 'past_due', 'ended', 'expired', 'withdrawn'));

create table premium_terminations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('cancel', 'withdraw')),
  name text not null check (length(name) between 1 and 200),
  email text not null check (length(email) between 3 and 320),
  account_id uuid references accounts (id) on delete set null,
  subscription_id uuid references premium_subscriptions (id) on delete set null,
  extraordinary boolean not null default false,
  reason text not null default '' check (length(reason) <= 2000),
  received_at timestamptz not null default now(),
  outcome text not null check (outcome in ('cancelled', 'withdrawn', 'already_ended', 'not_found', 'late_withdrawal')),
  effective_at timestamptz,
  needs_review boolean not null default false,
  handled_by uuid references accounts (id) on delete set null,
  handled_at timestamptz
);
create index premium_terminations_received_idx on premium_terminations (received_at desc);
alter table premium_subscriptions
  add column confirmed_at timestamptz,
  add column trial_reminded_at timestamptz,
  add column year_reminded_at timestamptz;
