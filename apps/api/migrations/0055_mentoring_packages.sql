
create table mentoring_packages (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants (id) on delete cascade,
  mentor_id    uuid not null references users (id) on delete cascade,
  title        text not null check (length(title) between 1 and 200),
  description  text not null default '' check (length(description) <= 2000),
  sessions     int not null check (sessions between 1 and 50),
  price_cents  integer check (price_cents is null or price_cents >= 50),
  currency     text not null default 'eur' check (currency ~ '^[a-z]{3}$'),
  valid_days   int check (valid_days is null or valid_days between 1 and 730),
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index mentoring_packages_mentor_idx on mentoring_packages (mentor_id);
alter table mentoring_packages enable row level security;
create policy tenant_isolation on mentoring_packages
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on mentoring_packages to academy_app;
create table mentoring_purchases (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenants (id) on delete cascade,
  workspace_id    uuid not null references mentoring_workspaces (id) on delete cascade,
  package_id      uuid references mentoring_packages (id) on delete set null,
  order_id        uuid references orders (id) on delete set null,
  title           text not null,
  sessions_total  int not null,
  sessions_used   int not null default 0 check (sessions_used >= 0),
  valid_until     timestamptz,
  status          text not null default 'active' check (status in ('active', 'refunded')),
  created_at      timestamptz not null default now(),
  check (sessions_used <= sessions_total)
);
create index mentoring_purchases_workspace_idx on mentoring_purchases (workspace_id, created_at);
create unique index mentoring_purchases_order_idx on mentoring_purchases (order_id) where order_id is not null;
alter table mentoring_purchases enable row level security;
create policy tenant_isolation on mentoring_purchases
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
create policy mentoring_member on mentoring_purchases as restrictive
  using (mentoring_can_see(workspace_id))
  with check (mentoring_can_see(workspace_id));
grant select, insert, update, delete on mentoring_purchases to academy_app;
alter table orders
  add column mentoring_package_id uuid references mentoring_packages (id) on delete restrict,
  drop constraint orders_one_item,
  add constraint orders_one_item check (num_nonnulls(course_id, live_session_id, mentoring_package_id) = 1);
create index orders_mentoring_package_idx on orders (mentoring_package_id) where mentoring_package_id is not null;
alter table bookings add column purchase_id uuid references mentoring_purchases (id) on delete set null;

alter table mentor_profiles add column requires_package boolean not null default false;
