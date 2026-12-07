create table course_kit_packages (
  tenant_id  uuid not null references tenants (id) on delete cascade,
  course_id  uuid not null references courses (id) on delete cascade,
  user_id    uuid not null references users (id) on delete cascade,
  status     text not null default 'open' check (status in ('open', 'sent', 'received', 'problem')),
  problem    text not null default '' check (length(problem) <= 2000),
  updated_at timestamptz not null default now(),
  primary key (course_id, user_id)
);
create index course_kit_packages_user_idx on course_kit_packages (user_id);
alter table course_kit_packages enable row level security;
create policy tenant_isolation on course_kit_packages
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update on course_kit_packages to academy_app;
alter table account_address_reads add column course_id uuid references courses (id) on delete set null;
