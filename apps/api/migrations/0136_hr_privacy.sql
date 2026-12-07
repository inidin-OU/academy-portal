create table hr_erased_people (
  tenant_id uuid not null,
  connection_id uuid not null,
  identity_hash text not null,
  primary key (connection_id, identity_hash),
  foreign key (tenant_id, connection_id) references hr_connections (tenant_id, id) on delete cascade
);
alter table hr_erased_people enable row level security;
create policy tenant_isolation on hr_erased_people
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, delete on hr_erased_people to academy_app;

create index hr_run_items_person_idx on hr_run_items (user_id) where user_id is not null;
create index hr_run_items_email_idx on hr_run_items (tenant_id, email) where user_id is null;
create index hr_person_links_person_idx on hr_person_links (user_id);
