
create table platform_payments (
  id             uuid primary key default gen_random_uuid(),
  stripe_id      text not null unique,
  payment_intent text,
  kind           text not null check (kind in ('premium', 'organisation_plan', 'point_pack', 'course_order', 'organisation_sale', 'other')),
  account_id     uuid references accounts (id) on delete set null,
  tenant_id      uuid references tenants (id) on delete set null,
  customer_email text,
  customer_name  text,
  description    text not null default '',
  amount_cents   integer not null,
  tax_cents      integer not null default 0,
  refunded_cents integer not null default 0,
  currency       text not null,
  status         text not null check (status in ('paid', 'failed', 'refunded', 'void')),
  invoice_url    text,
  invoice_pdf    text,
  live           boolean not null default false,
  occurred_at    timestamptz not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index platform_payments_time_idx on platform_payments (occurred_at desc);
create index platform_payments_account_idx on platform_payments (account_id, occurred_at desc);
create index platform_payments_tenant_idx on platform_payments (tenant_id, occurred_at desc);
create index platform_payments_intent_idx on platform_payments (payment_intent);
create table platform_stripe_state (
  id              boolean primary key default true check (id),
  last_event_at   timestamptz,
  last_event_type text,
  backfilled_at   timestamptz
);
insert into platform_stripe_state (id) values (true);
revoke all on platform_payments, platform_stripe_state from academy_app;
