create table course_point_lots (
  id            uuid primary key default gen_random_uuid(),
  account_id    uuid not null references accounts (id) on delete cascade,
  source        text not null check (source in ('pro_month', 'pack', 'refund')),
  period        date,
  points_total  int not null check (points_total > 0),
  points_left   int not null check (points_left >= 0),
  expires_at    timestamptz not null,
  created_at    timestamptz not null default now()
);
create unique index course_point_lots_month_idx on course_point_lots (account_id, period) where source = 'pro_month';
create index course_point_lots_account_idx on course_point_lots (account_id, expires_at);

create table course_point_spends (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null references accounts (id) on delete cascade,
  lot_id      uuid not null references course_point_lots (id) on delete cascade,
  points      int not null check (points > 0),
  order_id    uuid,
  created_at  timestamptz not null default now(),
  refunded_at timestamptz
);
create index course_point_spends_order_idx on course_point_spends (order_id);
grant select, insert, update on course_point_lots, course_point_spends to academy_app;
create table point_pack_orders (
  id            uuid primary key default gen_random_uuid(),
  account_id    uuid not null references accounts (id) on delete cascade,
  points        int not null,
  amount_cents  int not null,
  currency      text not null,
  status        text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'expired')),
  checkout_id   text unique,
  checkout_url  text,
  lot_id        uuid references course_point_lots (id) on delete set null,
  created_at    timestamptz not null default now(),
  paid_at       timestamptz
);
create table course_orders (
  id              uuid primary key default gen_random_uuid(),
  account_id      uuid not null references accounts (id) on delete cascade,
  tenant_id       uuid not null references tenants (id) on delete cascade,
  user_id         uuid not null references users (id) on delete cascade,
  wish_id         uuid references companion_wishes (id) on delete set null,
  size            text not null check (size in ('short', 'medium', 'long')),
  pay             text not null check (pay in ('points', 'money')),
  points          int,
  amount_cents    int,
  currency        text,
  status          text not null default 'pending' check (status in ('pending', 'paid', 'started', 'done', 'failed', 'cancelled', 'refunded', 'expired')),
  checkout_id     text unique,
  checkout_url    text,
  payment_intent  text,
  waiver_at       timestamptz,
  run_id          uuid unique references generation_runs (id) on delete set null,
  course_id       uuid references courses (id) on delete set null,
  created_at      timestamptz not null default now(),
  paid_at         timestamptz,
  finished_at     timestamptz
);
create index course_orders_user_idx on course_orders (user_id, created_at desc);
alter table course_orders enable row level security;
create policy tenant_isolation on course_orders
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
create policy companion_owner on course_orders as restrictive
  using (user_id = app_user_id())
  with check (user_id = app_user_id());
grant select, insert, update on course_orders to academy_app;
alter table companion_notices drop constraint companion_notices_kind_check;
alter table companion_notices add constraint companion_notices_kind_check
  check (kind in ('course', 'path_reminder', 'course_ready', 'course_objectives', 'course_delayed', 'course_failed'));
