
alter table orders
  add column subtotal_cents integer,
  add column discount_cents integer not null default 0,
  add column tax_cents integer,
  add column stripe_invoice_id text,
  add column invoice_number text,
  add column invoice_url text,
  add column receipt_url text;
