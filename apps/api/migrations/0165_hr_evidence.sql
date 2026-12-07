alter table hr_connections add column evidence jsonb;

create table hr_evidence (
  tenant_id       uuid not null references tenants (id) on delete cascade,
  connection_id   uuid not null references hr_connections (id) on delete cascade,
  record_id       uuid not null references training_records (id) on delete cascade,
  status          text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts        smallint not null default 0,
  next_attempt_at timestamptz not null default now(),
  error           text check (length(error) <= 500),
  external_ref    text check (length(external_ref) <= 200),
  created_at      timestamptz not null default now(),
  sent_at         timestamptz,
  primary key (connection_id, record_id)
);
create index hr_evidence_due on hr_evidence (next_attempt_at) where status = 'pending';
create table hr_evidence_courses (
  tenant_id     uuid not null references tenants (id) on delete cascade,
  connection_id uuid not null references hr_connections (id) on delete cascade,
  course_id     uuid not null references courses (id) on delete cascade,
  external_id   text not null check (length(external_id) <= 100),
  primary key (connection_id, course_id)
);

do $$ declare t text; begin
  foreach t in array array['hr_evidence', 'hr_evidence_courses'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
  end loop;
end $$;
grant select, insert, update, delete on hr_evidence, hr_evidence_courses to academy_app;
