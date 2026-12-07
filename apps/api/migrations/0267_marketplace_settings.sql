alter table platform_marketplace
  add column sale_model text check (sale_model in ('agency', 'resale')),
  add column providers text[] not null default '{}'
    check (providers <@ array['stripe', 'mollie', 'mangopay', 'adyen', 'viva', 'manual']::text[]),
  add column stripe_dashboard text not null default 'express' check (stripe_dashboard in ('express', 'full', 'none')),
  add column stripe_losses text not null default 'stripe' check (stripe_losses in ('stripe', 'platform')),
  add column stripe_agency_charge text not null default 'direct' check (stripe_agency_charge in ('direct', 'destination')),
  add column commission_bps integer not null default 0 check (commission_bps between 0 and 10000),
  add column commission_fixed_cents integer not null default 0 check (commission_fixed_cents between 0 and 1000000),
  add column stripe_fees_by text not null default 'platform' check (stripe_fees_by in ('platform', 'organisation')),
  add column hold_days integer not null default 14 check (hold_days between 0 and 365),
  add column payout_interval text not null default 'monthly' check (payout_interval in ('weekly', 'monthly')),
  add column payout_minimum_cents integer not null default 0 check (payout_minimum_cents between 0 and 10000000),
  add column payout_release text not null default 'approval' check (payout_release in ('approval', 'automatic')),
  add column refund_commission text not null default 'proportional' check (refund_commission in ('proportional', 'keep')),
  add column dispute_costs_by text not null default 'organisation' check (dispute_costs_by in ('organisation', 'platform')),
  add column claim_days integer not null default 90 check (claim_days between 1 and 3650),
  add column statements text not null default 'self_billing' check (statements in ('self_billing', 'organisation_invoices'));
alter table organisation_payments
  add column sale_model text check (sale_model in ('agency', 'resale')),
  add column providers text[]
    check (providers <@ array['stripe', 'mollie', 'mangopay', 'adyen', 'viva', 'manual']::text[]),
  add column commission_bps integer check (commission_bps between 0 and 10000),
  add column commission_fixed_cents integer check (commission_fixed_cents between 0 and 1000000);
alter table payment_settings add column invoice_note text check (char_length(invoice_note) <= 500);
update payment_settings set invoice_note =
  'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet (Kleinunternehmerregelung). / No VAT is charged under section 19 of the German VAT Act (small business).'
  where small_business;
