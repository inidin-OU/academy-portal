
create table org_course_settings (
  tenant_id     uuid primary key references tenants (id) on delete cascade,
  requests      boolean not null default false,
  cost_cap_eur  numeric(10, 2) not null default 3,
  hard_cap_eur  numeric(10, 2) not null default 6,
  downloads     boolean not null default false,
  updated_at    timestamptz not null default now(),
  updated_by    uuid references users (id) on delete set null
);
alter table org_course_settings enable row level security;
create policy tenant_isolation on org_course_settings
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update on org_course_settings to academy_app;
alter table generation_runs add column team boolean not null default false;
alter table courses add column downloads boolean;
