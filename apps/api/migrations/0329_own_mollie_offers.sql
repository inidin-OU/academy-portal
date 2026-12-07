
alter table course_offer_purchases
  add column payment_provider text not null default 'stripe' check (payment_provider in ('stripe', 'mollie')),
  add column voucher_from int not null default 0 check (voucher_from >= 0),
  add column voucher_payments int not null default 0 check (voucher_payments >= 0);

alter table organisation_payments
  add column mollie_scopes text;
alter table marketplace_invoices
  alter column order_id drop not null,
  add column offer_payment_id uuid unique references course_offer_payments (id) on delete cascade,
  add constraint marketplace_invoices_one_sale check ((order_id is null) <> (offer_payment_id is null));
