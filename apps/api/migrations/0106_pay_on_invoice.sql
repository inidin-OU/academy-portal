
alter table payment_settings
  add column invoice_payment boolean not null default false,
  add column invoice_due_days int not null default 14 check (invoice_due_days between 1 and 90),
  add column invoice_access text not null default 'payment' check (invoice_access in ('booking', 'payment'));

alter table orders
  add column payment_method text not null default 'checkout' check (payment_method in ('checkout', 'invoice')),
  add column due_at timestamptz,
  add column access_granted_at timestamptz;
create index orders_stripe_invoice_idx on orders (stripe_invoice_id) where stripe_invoice_id is not null;
