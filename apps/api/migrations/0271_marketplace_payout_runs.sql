alter table platform_marketplace
  add column payout_debtor_name text check (char_length(payout_debtor_name) <= 70),
  add column payout_debtor_iban text check (payout_debtor_iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}$'),
  add column payout_debtor_bic text check (payout_debtor_bic ~ '^[A-Z0-9]{8}([A-Z0-9]{3})?$');

create table marketplace_payout_runs (
  id           uuid primary key default gen_random_uuid(),
  number       bigserial unique,
  provider     text not null default 'manual' check (provider in ('stripe', 'mollie', 'mangopay', 'adyen', 'viva', 'manual')),
  status       text not null default 'prepared' check (status in ('prepared', 'released', 'cancelled')),
  cutoff       timestamptz not null,
  prepared_by  uuid references accounts (id) on delete set null,
  prepared_at  timestamptz not null default now(),
  released_by  uuid references accounts (id) on delete set null,
  released_at  timestamptz,
  cancelled_at timestamptz
);
create unique index marketplace_payout_runs_open on marketplace_payout_runs ((true)) where status = 'prepared';

create sequence marketplace_statement_number;
create table marketplace_payouts (
  id               uuid primary key default gen_random_uuid(),
  run_id           uuid not null references marketplace_payout_runs (id) on delete cascade,
  tenant_id        uuid not null references tenants (id) on delete cascade,
  amount_cents     integer not null check (amount_cents >= 0),
  currency         text not null,
  status           text not null check (status in ('prepared', 'withheld', 'released', 'paid', 'failed', 'cancelled')),
  withheld         text[] not null default '{}',
  statement_number text unique,
  paid_at          timestamptz,
  marked_by        uuid references accounts (id) on delete set null,
  failed_reason    text check (char_length(failed_reason) <= 300),
  created_at       timestamptz not null default now(),
  unique (run_id, tenant_id)
);
create index marketplace_payouts_tenant on marketplace_payouts (tenant_id, created_at desc);
alter table marketplace_entries add column payout_id uuid references marketplace_payouts (id) on delete set null;
create index marketplace_entries_payout on marketplace_entries (payout_id);

revoke all on marketplace_payout_runs, marketplace_payouts from academy_app;
