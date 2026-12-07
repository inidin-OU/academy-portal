alter table orders
  add column waiver_at timestamptz,
  add column waiver_kind text check (waiver_kind in ('content', 'service')),
  add column confirmed_at timestamptz,
  add constraint orders_waiver_check check ((waiver_at is null) = (waiver_kind is null));
alter table course_offer_purchases
  add column waiver_at timestamptz,
  add column confirmed_at timestamptz;
