-- deploy: expand (a new table and a widened check; the code before this release neither reads nor writes them)

create table if not exists lab_image_findings (
  tenant_id       uuid not null references tenants (id) on delete cascade,
  image_key       text not null check (length(image_key) between 1 and 40),
  version_number  integer not null check (version_number >= 1),
  advisory        text not null check (length(advisory) between 1 and 200),
  package         text not null check (length(package) between 1 and 300),
  installed       text not null check (length(installed) between 1 and 120),
  severity        text not null check (severity in ('critical', 'high', 'medium', 'low', 'unknown')),
  summary         text not null default '' check (length(summary) <= 500),
  fixed           text[] not null default '{}',
  first_seen_at   timestamptz not null,
  recorded_at     timestamptz not null default now(),
  primary key (tenant_id, image_key, version_number, advisory, package)
);
alter table lab_image_findings enable row level security;
create policy tenant_isolation on lab_image_findings
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select on lab_image_findings to academy_app;

alter table notifications drop constraint if exists notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('submission_graded', 'lab_submission_graded', 'lab_environment_moved', 'lab_image_security'));
