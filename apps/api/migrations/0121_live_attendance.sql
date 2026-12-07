alter table live_sessions add column kind text not null default 'online' check (kind in ('online','in_person'));
alter table live_sessions add column location text not null default '';
alter table live_sessions add column attendance_percent integer not null default 80 check (attendance_percent between 1 and 100);
alter table live_sessions add column attendance_minutes integer check (attendance_minutes between 1 and 1440);
alter table live_sessions add constraint attendance_location check (kind <> 'in_person' or length(trim(location)) > 0);
alter table learning_objects drop constraint learning_objects_type_check;
alter table learning_objects add constraint learning_objects_type_check check
  (type in ('video','reading','quiz','lab','scorm','live_recording','presentation','whiteboard','diagram','session'));

create table live_attendance_events (
  id text primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  session_id uuid not null references live_sessions(id) on delete cascade,
  user_id uuid references users(id) on delete cascade,
  room_sid text not null,
  participant_sid text not null default '',
  kind text not null check (kind in ('participant_joined','participant_left','room_finished','heartbeat')),
  occurred_at timestamptz not null,
  received_at timestamptz not null default now()
);
create index attendance_events_session on live_attendance_events(tenant_id,session_id,user_id,occurred_at);
create table live_attendance_marks (
  tenant_id uuid not null references tenants(id) on delete cascade,
  session_id uuid not null references live_sessions(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  status text not null check (status in ('present','absent','excused')),
  minutes integer not null check (minutes between 0 and 1440),
  note text not null,
  revision integer not null,
  confirmed_by uuid not null references users(id),
  confirmed_at timestamptz not null default now(),
  primary key(session_id,user_id)
);
create table live_attendance_history (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  session_id uuid not null references live_sessions(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  status text not null,
  minutes integer not null,
  note text not null,
  revision integer not null,
  actor_id uuid not null references users(id),
  created_at timestamptz not null default now(),
  foreign key(session_id,user_id) references live_attendance_marks(session_id,user_id) on delete cascade,
  unique(session_id,user_id,revision)
);
create table live_attendance_bookings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  session_id uuid not null references live_sessions(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  learning_object_id uuid references learning_objects(id) on delete set null,
  booked_at timestamptz not null default now(),
  credited_at timestamptz,
  revoked_at timestamptz,
  unique(user_id,learning_object_id,session_id)
);
alter table lo_progress add column attendance_booking_id uuid references live_attendance_bookings(id) on delete set null;
create table training_attendance_evidence (
  tenant_id uuid not null references tenants(id) on delete cascade,
  record_id uuid not null references training_records(id) on delete cascade,
  booking_id uuid not null references live_attendance_bookings(id) on delete cascade,
  primary key(record_id,booking_id)
);
create function remember_training_attendance() returns trigger language plpgsql as $$
begin
  if new.status = 'completed' and new.evidence_kind = 'course' then
    insert into training_attendance_evidence(tenant_id,record_id,booking_id)
      select new.tenant_id,new.id,p.attendance_booking_id from lo_progress p
      join learning_objects lo on lo.id=p.learning_object_id join course_modules m on m.id=lo.module_id
      join training_requirements q on q.course_id=m.course_id and q.id=new.requirement_id
      where p.user_id=new.user_id and p.status='completed' and p.attendance_booking_id is not null
      on conflict do nothing;
  end if;
  return new;
end $$;
create trigger training_attendance_evidence after insert or update of status on training_records
  for each row execute function remember_training_attendance();

do $$ declare t text; begin
  foreach t in array array['live_attendance_events','live_attendance_marks','live_attendance_history','live_attendance_bookings','training_attendance_evidence'] loop
    execute format('alter table %I enable row level security',t);
    execute format('create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',t);
    execute format('grant select,insert,update,delete on %I to academy_app',t);
  end loop;
end $$;
revoke update,delete on live_attendance_history from academy_app;

create function can_read_attendance(sid uuid, person uuid) returns boolean language sql stable as $$
  select current_setting('app.system',true) = 'on' or exists (
    select 1 from live_sessions s join users a on a.id=nullif(current_setting('app.user_id',true),'')::uuid
    where s.id=sid and s.mentoring_workspace_id is null and s.invitees is null
      and a.erased_at is null and a.suspended_at is null
      and (roles_can(a.roles,'manageOrg')
        or roles_can(a.roles,'teach') and (s.host_id=a.id or exists(select 1 from live_session_presenters p where p.session_id=sid and p.user_id=a.id))
        or person=a.id or person in (select user_id from managed_training_users(a.id))
        or person is null and exists(select 1 from live_participants p where p.session_id=sid and (p.user_id=a.id or p.user_id in (select user_id from managed_training_users(a.id)))))
  )
$$;
do $$ declare t text; begin
  foreach t in array array['live_attendance_events','live_attendance_marks','live_attendance_history','live_attendance_bookings'] loop
    execute format('drop policy tenant_isolation on %I',t);
    execute format('create policy attendance_scope on %I using (tenant_id = nullif(current_setting(''app.tenant_id'',true),'''')::uuid and can_read_attendance(session_id,user_id))',t);
  end loop;
end $$;
grant execute on function can_read_attendance(uuid,uuid) to academy_app;
create table badge_attendance_evidence (
  tenant_id uuid not null references tenants(id) on delete cascade,
  badge_id uuid not null references badges(id) on delete cascade,
  booking_id uuid not null references live_attendance_bookings(id) on delete cascade,
  primary key(badge_id,booking_id)
);
alter table badge_attendance_evidence enable row level security;
create policy tenant_isolation on badge_attendance_evidence
  using(tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid);
grant select,insert,delete on badge_attendance_evidence to academy_app;
drop index badges_course_idx;
create unique index badges_course_idx on badges(user_id,course_id) where training_record_id is null and revoked_at is null;
