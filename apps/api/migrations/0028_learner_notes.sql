
create table learner_notes (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references tenants (id) on delete cascade,
  user_id             uuid not null references users (id) on delete cascade,
  course_id           uuid not null references courses (id) on delete cascade,
  learning_object_id  uuid not null references learning_objects (id) on delete cascade,
  slide               int check (slide >= 0),
  position_ms         int check (position_ms >= 0),
  doc                 jsonb not null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index learner_notes_user_course_idx on learner_notes (tenant_id, user_id, course_id);
alter table learner_notes enable row level security;
create policy tenant_isolation on learner_notes
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on learner_notes to academy_app;
