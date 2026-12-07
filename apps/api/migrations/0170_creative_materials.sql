
create function creative_material_role(sid uuid) returns text
language sql stable security definer set search_path = pg_catalog, public as $$
  select case when creative_member_role(sid) in ('owner', 'trainer') then 'manager' else creative_member_role(sid) end
$$;
revoke all on function creative_material_role(uuid) from public;
grant execute on function creative_material_role(uuid) to academy_app;

create table material_templates (
  id           uuid primary key default gen_random_uuid(),
  space_id     uuid not null references creative_spaces (id) on delete cascade,
  project_id   uuid references creative_projects (id) on delete set null,
  title        text not null check (length(title) between 1 and 200),
  region       text not null default 'DE' check (length(region) between 2 and 100),
  returnable   boolean not null default false,
  archived     boolean not null default false,
  revision     integer not null default 1,
  created_at   timestamptz not null default now()
);
create index material_templates_space on material_templates (space_id, created_at);
create table material_template_versions (
  id           uuid primary key default gen_random_uuid(),
  template_id  uuid not null references material_templates (id) on delete cascade,
  number       integer not null check (number > 0),
  items        jsonb not null,
  instructions text not null default '' check (length(instructions) <= 20000),
  unit_cost_minor bigint not null check (unit_cost_minor >= 0),
  created_at   timestamptz not null default now(),
  unique (template_id, number)
);

create table material_budgets (
  id               uuid primary key default gen_random_uuid(),
  space_id         uuid not null references creative_spaces (id) on delete cascade,
  title            text not null check (length(title) between 1 and 200),
  currency         text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  cost_bearer      text not null default '' check (length(cost_bearer) <= 200),
  buffer_percent   numeric(5, 2) not null default 10 check (buffer_percent between 0 and 100),
  one_off_minor    bigint not null default 0 check (one_off_minor >= 0),
  shipping_minor   bigint not null default 0 check (shipping_minor >= 0),
  return_minor     bigint not null default 0 check (return_minor >= 0),
  approved_minor   bigint check (approved_minor >= 0),
  approved_by      uuid references creative_members (id) on delete set null,
  approved_at      timestamptz,
  revision         integer not null default 1,
  created_at       timestamptz not null default now()
);
create index material_budgets_space on material_budgets (space_id, created_at);
create table material_budget_lines (
  budget_id    uuid not null references material_budgets (id) on delete cascade,
  version_id   uuid not null references material_template_versions (id),
  packages     integer not null check (packages between 0 and 10000),
  self_sourced integer not null default 0 check (self_sourced >= 0 and self_sourced <= packages),
  primary key (budget_id, version_id)
);
create table material_cost_entries (
  id          uuid primary key default gen_random_uuid(),
  budget_id   uuid not null references material_budgets (id) on delete cascade,
  kind        text not null check (kind in ('committed', 'actual')),
  amount_minor bigint not null check (amount_minor between -100000000 and 100000000 and amount_minor <> 0),
  note        text not null check (length(note) between 1 and 500),
  created_by  uuid references creative_members (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index material_cost_entries_budget on material_cost_entries (budget_id, created_at);

create table material_packages (
  id           uuid primary key default gen_random_uuid(),
  space_id     uuid not null references creative_spaces (id) on delete cascade,
  budget_id    uuid not null references material_budgets (id) on delete cascade,
  version_id   uuid not null references material_template_versions (id),
  recipient_id uuid references creative_members (id) on delete set null,
  code         text not null unique check (code ~ '^[A-Z0-9]{8}$'),
  self_sourced boolean not null default false,
  status       text not null default 'planned' check (status in ('planned', 'approved', 'packed', 'sent', 'received', 'completed', 'cancelled')),
  revision     integer not null default 1,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (budget_id, recipient_id, version_id)
);
create index material_packages_space on material_packages (space_id, created_at);
create table material_shipments (
  id          uuid primary key default gen_random_uuid(),
  package_id  uuid not null references material_packages (id) on delete cascade,
  kind        text not null check (kind in ('outbound', 'replacement', 'return')),
  carrier     text not null default '' check (length(carrier) <= 100),
  tracking    text not null default '' check (length(tracking) <= 200),
  state       text not null default 'prepared' check (state in ('prepared', 'sent', 'received', 'lost')),
  note        text not null default '' check (length(note) <= 1000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index material_shipments_package on material_shipments (package_id, created_at);

create table material_issues (
  id          uuid primary key default gen_random_uuid(),
  package_id  uuid not null references material_packages (id) on delete cascade,
  reporter_id uuid references creative_members (id) on delete set null,
  kind        text not null check (kind in ('missing', 'damaged', 'wrong', 'other')),
  note        text not null check (length(note) between 1 and 2000),
  resolved_at timestamptz,
  created_at  timestamptz not null default now()
);
create table material_addresses (
  space_id     uuid not null references creative_spaces (id) on delete cascade,
  member_id    uuid not null references creative_members (id) on delete cascade,
  sealed       text not null,
  delete_after date not null,
  updated_at   timestamptz not null default now(),
  primary key (space_id, member_id)
);
create table material_exports (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references creative_spaces (id) on delete cascade,
  budget_id   uuid references material_budgets (id) on delete set null,
  member_id   uuid references creative_members (id) on delete set null,
  kind        text not null check (kind in ('packing', 'shipping')),
  rows        integer not null,
  created_at  timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['material_templates', 'material_template_versions', 'material_budgets', 'material_budget_lines',
    'material_cost_entries', 'material_packages', 'material_shipments', 'material_issues', 'material_addresses', 'material_exports'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
grant select, insert, update on material_templates, material_budgets, material_budget_lines, material_packages, material_shipments, material_issues to academy_app;
grant select, insert on material_template_versions, material_cost_entries, material_exports to academy_app;
grant select, insert, update, delete on material_addresses to academy_app;
grant delete on material_budget_lines to academy_app;
create function material_template_role(tid uuid) returns text
language sql stable security definer set search_path = pg_catalog, public as $$
  select creative_material_role(t.space_id) from material_templates t where t.id = tid
$$;
create function material_receives(tid uuid, vid uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (select 1 from material_packages p join material_template_versions v on v.id = p.version_id
    where (v.template_id = tid or v.id = vid) and p.recipient_id = creative_current_member_id(p.space_id))
$$;
revoke all on function material_template_role(uuid), material_receives(uuid, uuid) from public;
grant execute on function material_template_role(uuid), material_receives(uuid, uuid) to academy_app;
create policy material_templates_read on material_templates for select
  using (creative_material_role(space_id) in ('manager', 'budget', 'logistics') or material_receives(id, null));
create policy material_templates_write on material_templates for insert with check (creative_material_role(space_id) = 'manager');
create policy material_templates_update on material_templates for update using (creative_material_role(space_id) = 'manager');
create policy material_versions_read on material_template_versions for select
  using (material_template_role(template_id) in ('manager', 'budget', 'logistics') or material_receives(null, id));
create policy material_versions_write on material_template_versions for insert with check (material_template_role(template_id) = 'manager');

create policy material_budgets_read on material_budgets for select using (creative_material_role(space_id) in ('manager', 'budget', 'logistics'));
create policy material_budgets_write on material_budgets for insert with check (creative_material_role(space_id) = 'manager');
create policy material_budgets_update on material_budgets for update using (creative_material_role(space_id) in ('manager', 'budget'));
create policy material_lines_read on material_budget_lines for select
  using (exists (select 1 from material_budgets b where b.id = budget_id and creative_material_role(b.space_id) in ('manager', 'budget', 'logistics')));
create policy material_lines_write on material_budget_lines for all
  using (exists (select 1 from material_budgets b where b.id = budget_id and creative_material_role(b.space_id) = 'manager'))
  with check (exists (select 1 from material_budgets b where b.id = budget_id and creative_material_role(b.space_id) = 'manager'));
create policy material_costs_read on material_cost_entries for select
  using (exists (select 1 from material_budgets b where b.id = budget_id and creative_material_role(b.space_id) in ('manager', 'budget')));
create policy material_costs_write on material_cost_entries for insert
  with check (exists (select 1 from material_budgets b where b.id = budget_id and creative_material_role(b.space_id) = 'budget'));
create policy material_packages_read on material_packages for select
  using (creative_material_role(space_id) in ('manager', 'budget', 'logistics') or recipient_id = creative_current_member_id(space_id));
create policy material_packages_write on material_packages for insert with check (creative_material_role(space_id) = 'manager');
create policy material_packages_update on material_packages for update
  using (creative_material_role(space_id) in ('manager', 'logistics') or recipient_id = creative_current_member_id(space_id));
create policy material_shipments_read on material_shipments for select
  using (exists (select 1 from material_packages p where p.id = package_id
    and (creative_material_role(p.space_id) in ('manager', 'logistics') or p.recipient_id = creative_current_member_id(p.space_id))));
create policy material_shipments_write on material_shipments for insert
  with check (exists (select 1 from material_packages p where p.id = package_id and creative_material_role(p.space_id) = 'logistics'));
create policy material_shipments_update on material_shipments for update
  using (exists (select 1 from material_packages p where p.id = package_id
    and (creative_material_role(p.space_id) = 'logistics' or p.recipient_id = creative_current_member_id(p.space_id))));
create policy material_issues_read on material_issues for select
  using (exists (select 1 from material_packages p where p.id = package_id
    and (creative_material_role(p.space_id) in ('manager', 'logistics') or p.recipient_id = creative_current_member_id(p.space_id))));
create policy material_issues_write on material_issues for insert
  with check (exists (select 1 from material_packages p where p.id = package_id and p.recipient_id = creative_current_member_id(p.space_id)));
create policy material_issues_update on material_issues for update
  using (exists (select 1 from material_packages p where p.id = package_id and creative_material_role(p.space_id) in ('manager', 'logistics')));
create policy material_addresses_own on material_addresses for all
  using (member_id = creative_current_member_id(space_id)) with check (member_id = creative_current_member_id(space_id));
create policy material_addresses_logistics on material_addresses for select using (creative_material_role(space_id) = 'logistics');
create policy material_exports_read on material_exports for select using (creative_material_role(space_id) in ('manager', 'logistics'));
create policy material_exports_write on material_exports for insert with check (creative_material_role(space_id) in ('manager', 'logistics'));
create function material_revision() returns trigger language plpgsql as $$
begin new.revision = old.revision + 1; return new; end $$;
create trigger material_templates_revision before update on material_templates for each row execute function material_revision();
create trigger material_budgets_revision before update on material_budgets for each row execute function material_revision();
create trigger material_packages_revision before update on material_packages for each row execute function material_revision();
