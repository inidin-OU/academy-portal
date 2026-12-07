
alter table organisation_payments
  add column stripe_connected_account text unique,
  add column stripe_connected_status jsonb,
  add column stripe_connected_at timestamptz,
  add column payout_provider text check (payout_provider in ('stripe', 'mollie', 'mangopay', 'adyen', 'viva', 'manual'));
drop index marketplace_payout_runs_open;
create unique index marketplace_payout_runs_open on marketplace_payout_runs (provider) where status = 'prepared';

alter table marketplace_payouts add column provider_transfer_id text;
