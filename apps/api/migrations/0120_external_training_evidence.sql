create table external_trainings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  user_id uuid not null,
  title text not null,
  provider text not null,
  completed_on date not null,
  valid_until date,
  passed boolean not null,
  score numeric(5,4) check (score between 0 and 1),
  status text not null check (status in ('submitted','approved','rejected')),
  kind text not null check (kind in ('external','import')),
  source text not null,
  external_id text,
  import_hash text,
  file_name text,
  file_type text,
  file_bytes integer,
  file_key text,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  reason text,
  unique (tenant_id, id),
  unique (tenant_id, id, user_id),
  unique (tenant_id, source, external_id),
  foreign key (tenant_id, user_id) references users(tenant_id, id),
  foreign key (tenant_id, created_by) references users(tenant_id, id),
  foreign key (tenant_id, reviewed_by) references users(tenant_id, id),
  check (valid_until is null or valid_until >= completed_on),
  check ((file_name is null and file_key is null and file_type is null and file_bytes is null)
    or (file_name is not null and file_key is not null and file_type is not null and file_bytes between 1 and 10485760)),
  check ((status = 'submitted' and reviewed_by is null and reviewed_at is null)
    or (status <> 'submitted' and reviewed_by is not null and reviewed_at is not null))
);
create index external_trainings_person_idx on external_trainings(tenant_id, user_id, created_at desc);
alter table training_records add column evidence_kind text not null default 'course'
  check (evidence_kind in ('course','program','external','import'));
alter table training_records add column evidence_id uuid;
alter table training_records add constraint training_record_evidence_person_fk
  foreign key (tenant_id, evidence_id, user_id) references external_trainings(tenant_id, id, user_id);
create unique index training_record_evidence_once on training_records(evidence_id) where evidence_id is not null;

create table external_training_events (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  tenant_id uuid not null references tenants(id) on delete cascade,
  evidence_id uuid not null,
  actor_id uuid not null,
  action text not null check (action in ('submitted','approved','rejected','imported','credited')),
  reason text,
  record_id uuid references training_records(id),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, evidence_id) references external_trainings(tenant_id, id) on delete cascade,
  foreign key (tenant_id, actor_id) references users(tenant_id, id)
);
create function can_read_external_training(person uuid) returns boolean language sql stable as $$
  select current_setting('app.system', true) = 'on' or exists (
    select 1 from users a where a.id = nullif(current_setting('app.user_id', true), '')::uuid
      and a.tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
      and not a.external and a.erased_at is null and a.suspended_at is null
      and (a.id = person or 'org_admin' = any(a.roles) or person in (select user_id from managed_training_users(a.id)))
  );
$$;
alter table external_trainings enable row level security;
alter table external_training_events enable row level security;
create policy external_training_access on external_trainings
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and can_read_external_training(user_id));
create policy external_training_event_access on external_training_events
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
    and exists (select 1 from external_trainings e where e.id = evidence_id));
grant select, insert, update, delete on external_trainings to academy_app;
grant select, insert on external_training_events to academy_app;
grant usage, select on sequence external_training_events_seq_seq to academy_app;
grant execute on function can_read_external_training(uuid) to academy_app;
