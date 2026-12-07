-- deploy: expand
create table lti_resource_links (
  platform_id  uuid not null references lti_platforms (id) on delete cascade,
  course_id    uuid not null references courses (id) on delete cascade,
  tenant_id    uuid not null references tenants (id) on delete cascade,
  created_by   uuid references users (id) on delete set null,
  created_at   timestamptz not null default now(),
  primary key (platform_id, course_id)
);
create index lti_resource_links_tenant_idx on lti_resource_links (tenant_id);
alter table lti_resource_links enable row level security;
create policy tenant_isolation on lti_resource_links
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on lti_resource_links to academy_app;

insert into lti_resource_links (platform_id, course_id, tenant_id)
select distinct platform_id, course_id, tenant_id from lti_grade_targets
on conflict do nothing;
