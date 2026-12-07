-- deploy: expand

create table course_features (
  key         text primary key check (key in ('read_aloud', 'audio_narrated', 'audio_dialog')),
  prices      jsonb not null check (jsonb_typeof(prices) = 'object'),
  audience    text[] not null default '{pro,free}' check (audience <@ '{pro,free}'::text[]),
  published   boolean not null default false,
  position    int not null default 0,
  updated_at  timestamptz not null default now()
);
grant select on course_features to academy_app;
insert into course_features (key, prices, position) values
  ('read_aloud',     '{"short":{"points":0,"cents":0},"medium":{"points":0,"cents":0},"long":{"points":0,"cents":0}}', 1),
  ('audio_narrated', '{"short":{"points":0,"cents":0},"medium":{"points":0,"cents":0},"long":{"points":0,"cents":0}}', 2),
  ('audio_dialog',   '{"short":{"points":0,"cents":0},"medium":{"points":0,"cents":0},"long":{"points":0,"cents":0}}', 3)
on conflict (key) do nothing;
create table course_feature_orders (
  id               uuid primary key default gen_random_uuid(),
  account_id       uuid not null references accounts (id) on delete cascade,
  course_id        uuid not null references courses (id) on delete cascade,
  pay              text not null check (pay in ('points', 'money')),
  points           int check (points >= 0),
  amount_cents     int check (amount_cents >= 0),
  currency         text,
  status           text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'expired', 'refunded')),
  checkout_id      text unique,
  checkout_url     text,
  payment_intent   text,
  waiver_at        timestamptz,
  waiver_two_step  boolean not null default false,
  created_at       timestamptz not null default now(),
  paid_at          timestamptz
);
create index course_feature_orders_account_idx on course_feature_orders (account_id, created_at desc);
create table course_feature_grants (
  id               uuid primary key default gen_random_uuid(),
  account_id       uuid not null references accounts (id) on delete cascade,
  course_id        uuid references courses (id) on delete cascade,
  course_order_id  uuid references course_orders (id) on delete cascade,
  feature_order_id uuid references course_feature_orders (id) on delete cascade,
  feature          text not null references course_features (key),
  size             text not null check (size in ('short', 'medium', 'long')),
  points           int check (points >= 0),
  cents            int check (cents >= 0),
  status           text not null default 'pending' check (status in ('pending', 'ordered', 'ready', 'failed', 'returned')),
  created_at       timestamptz not null default now(),
  ready_at         timestamptz,
  check (course_id is not null or course_order_id is not null),
  check ((course_order_id is null) <> (feature_order_id is null))
);
create unique index course_feature_grants_once_idx on course_feature_grants (account_id, course_id, feature)
  where course_id is not null and status in ('pending', 'ordered', 'ready');
create index course_feature_grants_order_idx on course_feature_grants (course_order_id) where course_order_id is not null;
create index course_feature_grants_feature_order_idx on course_feature_grants (feature_order_id) where feature_order_id is not null;
create index course_feature_grants_due_idx on course_feature_grants (course_id) where status = 'ordered';
grant select, insert, update on course_feature_orders, course_feature_grants to academy_app;
alter table course_point_lots drop constraint if exists course_point_lots_source_check;
alter table course_point_lots add constraint course_point_lots_source_check check (source in ('pro_month', 'pack', 'refund', 'voucher', 'goodwill'));
alter table course_point_lots add column source_ref uuid;
alter table course_point_lots add column reason text check (char_length(reason) <= 500);
alter table course_point_lots add column created_by uuid;
alter table course_point_spends add column grant_id uuid references course_feature_grants (id) on delete set null;
create index course_point_spends_grant_idx on course_point_spends (grant_id) where grant_id is not null;
alter table platform_vouchers add column points int check (points between 1 and 200);
alter table platform_vouchers add column points_days int check (points_days between 1 and 365);
alter table platform_vouchers drop constraint if exists platform_vouchers_applies_to_check;
alter table platform_vouchers add constraint platform_vouchers_applies_to_check
  check (applies_to in ('all', 'premium', 'organisation_plan', 'course_request', 'point_pack', 'points'));
alter table platform_vouchers add constraint platform_vouchers_points_kind_check
  check ((applies_to = 'points') = (points is not null) and (points is null) = (points_days is null));
do $$
declare
  c text;
begin
  select conname into c from pg_constraint
  where conrelid = 'platform_vouchers'::regclass and contype = 'c'
    and pg_get_constraintdef(oid) like '%(percent_off IS NULL) <> (amount_off_cents IS NULL)%';
  if c is not null then
    execute format('alter table platform_vouchers drop constraint %I', c);
  end if;
end $$;
alter table platform_vouchers add constraint platform_vouchers_discount_check check (
  case when applies_to = 'points' then percent_off is null and amount_off_cents is null
       else (percent_off is null) <> (amount_off_cents is null) end);
alter table platform_voucher_redemptions drop constraint if exists platform_voucher_redemptions_kind_check;
alter table platform_voucher_redemptions add constraint platform_voucher_redemptions_kind_check
  check (kind in ('premium', 'organisation_plan', 'course_request', 'point_pack', 'points'));
alter table platform_payments drop constraint platform_payments_kind_check;
alter table platform_payments add constraint platform_payments_kind_check
  check (kind in ('premium', 'organisation_plan', 'organisation_addon', 'point_pack', 'course_order', 'course_feature', 'organisation_sale', 'other'));
alter table contract_acceptances drop constraint if exists contract_acceptances_kind_check;
alter table contract_acceptances add constraint contract_acceptances_kind_check
  check (kind in ('premium', 'course_order', 'order', 'course_offer_purchase', 'course_feature_order'));
