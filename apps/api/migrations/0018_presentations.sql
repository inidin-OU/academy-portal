
create table presentations (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  kind        text not null check (kind in ('pdf', 'canvas')),
  title       text not null,
  file_key    text,
  pages       jsonb not null default '[]',
  deck        jsonb,
  created_by  uuid references users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index presentations_tenant_idx on presentations (tenant_id, updated_at desc);
alter table presentations enable row level security;
create policy tenant_isolation on presentations
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on presentations to academy_app;

alter table learning_objects drop constraint learning_objects_type_check;
alter table learning_objects add constraint learning_objects_type_check
  check (type in ('video', 'reading', 'quiz', 'lab', 'scorm', 'live_recording', 'presentation'));
create index learning_objects_presentation_idx on learning_objects ((content ->> 'presentationId')) where type = 'presentation';
