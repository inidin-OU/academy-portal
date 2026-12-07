create table course_source_alerts (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references tenants (id) on delete cascade,
  course_source_id    bigint not null unique references course_sources (id) on delete cascade,
  course_id           uuid not null references courses (id) on delete cascade,
  learning_object_id  uuid not null references learning_objects (id) on delete cascade,
  kind                text not null check (kind in ('changed', 'gone')),
  status              text not null default 'open' check (status in ('open', 'resolved')),
  notified_at         timestamptz,
  resolved_by         uuid references users (id) on delete set null,
  resolved_at         timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index course_source_alerts_course_idx on course_source_alerts (course_id, status);
create table lesson_revisions (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references tenants (id) on delete cascade,
  course_id           uuid not null references courses (id) on delete cascade,
  learning_object_id  uuid not null references learning_objects (id) on delete cascade,
  status              text not null default 'queued' check (status in ('queued', 'running', 'ready', 'applied', 'dismissed', 'failed')),
  body                text,
  sources             jsonb not null default '[]',
  error               text,
  attempts            int not null default 0,
  run_after           timestamptz not null default now(),
  locked_until        timestamptz,
  created_by          uuid references users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create unique index lesson_revisions_active_idx on lesson_revisions (learning_object_id) where status in ('queued', 'running', 'ready');
create index lesson_revisions_due_idx on lesson_revisions (run_after) where status in ('queued', 'running');

do $$
declare t text;
begin
  foreach t in array array['course_source_alerts', 'lesson_revisions'] loop
    execute format('alter table %I enable row level security', t);
    execute format($p$create policy tenant_isolation on %I
      using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
