alter table organisation_profiles
  add column seat_country text check (seat_country ~ '^[A-Z]{2}$'),
  add column withdrawal_confirmations boolean not null default true;
alter table orders add column waiver_two_step boolean not null default false;
alter table course_offer_purchases add column waiver_two_step boolean not null default false;
alter table course_orders add column waiver_two_step boolean not null default false;
