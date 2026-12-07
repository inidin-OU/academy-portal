
alter table learning_objects drop constraint learning_objects_type_check;
alter table learning_objects add constraint learning_objects_type_check check
  (type in ('video','reading','quiz','lab','scorm','live_recording','presentation','whiteboard','diagram','session','assignment','policy'));

create table policy_acknowledgements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id) on delete cascade,
  learning_object_id uuid not null references learning_objects (id) on delete cascade,
  user_id uuid not null references users (id) on delete cascade,
  course_version_id uuid references course_versions (id) on delete set null,
  version_number integer,
  statement text not null check (length(statement) <= 1000),
  text_sha256 text not null,
  acknowledged_at timestamptz not null default now()
);
create index policy_acknowledgements_item_idx on policy_acknowledgements (learning_object_id, acknowledged_at desc);
create index policy_acknowledgements_user_idx on policy_acknowledgements (tenant_id, user_id);

alter table policy_acknowledgements enable row level security;
create policy tenant_isolation on policy_acknowledgements
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert on policy_acknowledgements to academy_app;

create function version_policy_acknowledgements() returns trigger language plpgsql as $$
begin
  new.course_version_id := course_version_now((select m.course_id from learning_objects lo join course_modules m on m.id = lo.module_id where lo.id = new.learning_object_id));
  new.version_number := (select number from course_versions where id = new.course_version_id);
  return new;
end
$$;
create trigger version_policy_acknowledgements before insert on policy_acknowledgements for each row execute function version_policy_acknowledgements();
