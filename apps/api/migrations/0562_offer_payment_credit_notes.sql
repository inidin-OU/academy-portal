-- deploy: expand
alter table course_offer_payments add column reversed_cents integer
  check (reversed_cents between 0 and amount_cents);

alter table marketplace_invoices
  add column corrected_payment_id uuid references course_offer_payments(id) on delete cascade,
  add column corrects_number text,
  add column corrects_day text,
  drop constraint marketplace_invoices_one_sale,
  add constraint marketplace_invoices_one_sale check (num_nonnulls(order_id, offer_payment_id, corrected_payment_id) = 1),
  add constraint marketplace_invoices_correction check (
    (corrected_payment_id is null and corrects_number is null and corrects_day is null) or
    (corrected_payment_id is not null and corrects_number is not null and corrects_day is not null)
  );
create index marketplace_invoices_corrected_payment on marketplace_invoices(corrected_payment_id)
  where corrected_payment_id is not null;
