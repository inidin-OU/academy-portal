alter table vouchers drop constraint vouchers_applies_to_check;
alter table vouchers add constraint vouchers_applies_to_check check (applies_to in ('all', 'course', 'live', 'mentoring', 'offer'));
alter table vouchers add column duration text not null default 'once' check (duration in ('once', 'months'));
alter table vouchers add column duration_months int check (duration_months between 1 and 36);
alter table vouchers add constraint vouchers_duration_number_check check ((duration = 'months') = (duration_months is not null));
alter table course_offer_purchases add column voucher_id uuid references vouchers (id) on delete set null;
alter table course_offer_purchases add column discount_cents int not null default 0 check (discount_cents >= 0);
alter table course_offer_purchases add column voucher_at timestamptz;
create index course_offer_purchases_voucher_idx on course_offer_purchases (voucher_id) where voucher_id is not null;
