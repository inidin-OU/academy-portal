create table lab_node_minutes (
  node_id       uuid not null references lab_nodes (id) on delete cascade,
  minute        timestamptz not null,
  cpus          int not null,
  load1         real not null,
  mem_total_mb  int not null,
  mem_free_mb   int not null,
  disk_total_mb int,
  disk_free_mb  int,
  sessions      int not null default 0,
  running       int not null default 0,
  primary key (node_id, minute)
);
create index lab_node_minutes_minute_idx on lab_node_minutes (minute);

create table lab_node_hours (
  node_id           uuid not null references lab_nodes (id) on delete cascade,
  hour              timestamptz not null,
  minutes           int not null,
  load1_avg         real not null,
  load1_max         real not null,
  mem_used_pct_avg  real not null,
  mem_used_pct_max  real not null,
  disk_used_pct_max real,
  sessions_avg      real not null,
  sessions_max      int not null,
  running_max       int not null,
  primary key (node_id, hour)
);
create index lab_node_hours_hour_idx on lab_node_hours (hour);
create table lab_start_refusals (
  id         uuid primary key default gen_random_uuid(),
  pool       uuid references tenants (id) on delete cascade,
  tenant_id  uuid references tenants (id) on delete cascade,
  at         timestamptz not null default now()
);
create index lab_start_refusals_at_idx on lab_start_refusals (at);
alter table lab_sessions add column ready_at timestamptz;
