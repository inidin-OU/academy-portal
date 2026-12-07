
create table webhook_subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id) on delete cascade,
  url text not null check (url like 'https://%' or url like 'http://%'),
  description text not null default '' check (length(description) <= 200),
  events text[] not null check (cardinality(events) > 0),
  secret text not null,
  secret_hint text not null,
  active boolean not null default true,
  paused_reason text check (paused_reason in ('failing')),
  created_by uuid references users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_success_at timestamptz,
  last_failure_at timestamptz
);
create index webhook_subscriptions_tenant_idx on webhook_subscriptions (tenant_id);

create table webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id) on delete cascade,
  subscription_id uuid not null references webhook_subscriptions (id) on delete cascade,
  event_id uuid not null,
  event_type text not null,
  dedupe_key text not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'delivered', 'failed')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  leased_until timestamptz,
  last_status integer,
  last_error text,
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  unique (subscription_id, dedupe_key)
);
create index webhook_deliveries_due_idx on webhook_deliveries (next_attempt_at) where status = 'pending';
create index webhook_deliveries_subscription_idx on webhook_deliveries (subscription_id, created_at desc);
create index webhook_deliveries_created_idx on webhook_deliveries (created_at);

do $$
declare t text;
begin
  foreach t in array array['webhook_subscriptions', 'webhook_deliveries'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
create function webhook_emit(p_tenant uuid, p_type text, p_subject text, p_data jsonb, p_dedupe text default null)
returns void language plpgsql security definer set search_path = public as $$
declare ev uuid := gen_random_uuid();
begin
  if nullif(current_setting('app.tenant_id', true), '') is not null and p_tenant <> current_setting('app.tenant_id', true)::uuid then
    return;
  end if;
  insert into webhook_deliveries (tenant_id, subscription_id, event_id, event_type, dedupe_key, payload)
  select p_tenant, s.id, ev, p_type, coalesce(p_dedupe, ev::text),
    jsonb_build_object(
      'specversion', '1.0', 'id', ev, 'type', p_type, 'source', 'academy', 'subject', p_subject,
      'time', to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'datacontenttype', 'application/json', 'organisationid', p_tenant, 'data', p_data)
  from webhook_subscriptions s
  where s.tenant_id = p_tenant and s.active and p_type = any(s.events)
  on conflict (subscription_id, dedupe_key) do nothing;
end
$$;
revoke all on function webhook_emit(uuid, text, text, jsonb, text) from public;
grant execute on function webhook_emit(uuid, text, text, jsonb, text) to academy_app;
create function webhook_people() returns trigger language plpgsql as $$
declare changed text[] := '{}';
begin
  if tg_op = 'INSERT' then
    if new.erased_at is null then
      perform webhook_emit(new.tenant_id, 'person.created', 'people/' || new.id,
        jsonb_build_object('personId', new.id, 'email', new.email, 'external', new.external));
    end if;
    return null;
  end if;
  if old.erased_at is null and new.erased_at is not null then
    perform webhook_emit(new.tenant_id, 'person.erased', 'people/' || new.id, jsonb_build_object('personId', new.id));
    return null;
  end if;
  if new.erased_at is not null then return null; end if;
  if old.suspended_at is null and new.suspended_at is not null then
    perform webhook_emit(new.tenant_id, 'person.deactivated', 'people/' || new.id, jsonb_build_object('personId', new.id));
  elsif old.suspended_at is not null and new.suspended_at is null then
    perform webhook_emit(new.tenant_id, 'person.reactivated', 'people/' || new.id, jsonb_build_object('personId', new.id));
  end if;
  if new.email is distinct from old.email then changed := array_append(changed, 'email'); end if;
  if new.name is distinct from old.name or new.first_name is distinct from old.first_name or new.last_name is distinct from old.last_name then
    changed := array_append(changed, 'name');
  end if;
  if new.roles is distinct from old.roles then changed := array_append(changed, 'roles'); end if;
  if new.job_title is distinct from old.job_title then changed := array_append(changed, 'jobTitle'); end if;
  if new.department is distinct from old.department then changed := array_append(changed, 'department'); end if;
  if new.location is distinct from old.location then changed := array_append(changed, 'location'); end if;
  if new.employee_number is distinct from old.employee_number then changed := array_append(changed, 'employeeNumber'); end if;
  if new.entry_date is distinct from old.entry_date then changed := array_append(changed, 'entryDate'); end if;
  if new.manager_id is distinct from old.manager_id then changed := array_append(changed, 'managerId'); end if;
  if cardinality(changed) > 0 then
    perform webhook_emit(new.tenant_id, 'person.updated', 'people/' || new.id, jsonb_build_object('personId', new.id, 'changed', to_jsonb(changed)));
  end if;
  return null;
end
$$;
create trigger webhook_people after insert or update on users for each row execute function webhook_people();
create function webhook_enrollments() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' and new.status = 'active' then
    perform webhook_emit(new.tenant_id, 'enrollment.created', 'courses/' || new.course_id || '/people/' || new.user_id,
      jsonb_build_object('courseId', new.course_id, 'personId', new.user_id, 'source', new.source, 'dueAt', new.due_at));
  elsif tg_op = 'UPDATE' and old.status = 'active' and new.status = 'revoked' then
    perform webhook_emit(new.tenant_id, 'enrollment.revoked', 'courses/' || new.course_id || '/people/' || new.user_id,
      jsonb_build_object('courseId', new.course_id, 'personId', new.user_id));
  elsif tg_op = 'UPDATE' and old.status = 'revoked' and new.status = 'active' then
    perform webhook_emit(new.tenant_id, 'enrollment.created', 'courses/' || new.course_id || '/people/' || new.user_id,
      jsonb_build_object('courseId', new.course_id, 'personId', new.user_id, 'source', new.source, 'dueAt', new.due_at));
  end if;
  return null;
end
$$;
create trigger webhook_enrollments after insert or update of status on course_enrollments for each row execute function webhook_enrollments();
create function webhook_badges() returns trigger language plpgsql as $$
begin
  if (tg_op = 'INSERT' and new.revoked_at is null) or (tg_op = 'UPDATE' and old.revoked_at is not null and new.revoked_at is null) then
    perform webhook_emit(new.tenant_id, 'course.completed', 'courses/' || new.course_id || '/people/' || new.user_id,
      jsonb_build_object('courseId', new.course_id, 'personId', new.user_id, 'completedAt', new.issued_at));
  elsif tg_op = 'UPDATE' and old.revoked_at is null and new.revoked_at is not null then
    perform webhook_emit(new.tenant_id, 'course.completion_revoked', 'courses/' || new.course_id || '/people/' || new.user_id,
      jsonb_build_object('courseId', new.course_id, 'personId', new.user_id));
  end if;
  return null;
end
$$;
create trigger webhook_badges after insert or update of revoked_at on badges for each row execute function webhook_badges();
create function webhook_training_data(r training_records) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'recordId', r.id, 'requirementId', r.requirement_id, 'personId', r.user_id,
    'courseId', q.course_id, 'teamId', q.team_id, 'kind', q.kind,
    'dueAt', r.due_at, 'completedAt', r.completed_at, 'validUntil', r.valid_until, 'passed', r.passed)
  from training_requirements q where q.id = r.requirement_id
$$;

create function webhook_training() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    perform webhook_emit(new.tenant_id, case when new.status = 'completed' then 'training.completed' else 'training.assigned' end,
      'training-records/' || new.id, webhook_training_data(new));
  elsif old.status = 'open' and new.status = 'completed' then
    perform webhook_emit(new.tenant_id, 'training.completed', 'training-records/' || new.id, webhook_training_data(new));
  elsif old.status = 'open' and new.status = 'dropped' then
    perform webhook_emit(new.tenant_id, 'training.dropped', 'training-records/' || new.id, webhook_training_data(new));
  elsif old.status = 'completed' and new.status = 'dropped' then
    perform webhook_emit(new.tenant_id, 'training.completion_revoked', 'training-records/' || new.id, webhook_training_data(new));
  end if;
  return null;
end
$$;
create trigger webhook_training after insert or update of status on training_records for each row execute function webhook_training();
create function webhook_courses() returns trigger language plpgsql as $$
begin
  if new.status = 'published' and (tg_op = 'INSERT' or old.status <> 'published') then
    perform webhook_emit(new.tenant_id, 'course.published', 'courses/' || new.id, jsonb_build_object('courseId', new.id, 'title', new.title));
  end if;
  return null;
end
$$;
create trigger webhook_courses after insert or update of status on courses for each row execute function webhook_courses();
create function webhook_live_sessions() returns trigger language plpgsql as $$
declare data jsonb;
begin
  if new.visibility = 'invite' or new.mentoring_workspace_id is not null then return null; end if;
  data := jsonb_build_object('sessionId', new.id, 'courseId', new.course_id, 'title', new.title, 'kind', new.kind,
    'scheduledStart', new.scheduled_start, 'durationMinutes', new.duration_minutes);
  if tg_op = 'INSERT' then
    perform webhook_emit(new.tenant_id, 'live_session.scheduled', 'live-sessions/' || new.id, data);
  elsif old.cancelled_at is null and new.cancelled_at is not null then
    perform webhook_emit(new.tenant_id, 'live_session.cancelled', 'live-sessions/' || new.id, data);
  elsif new.cancelled_at is null and (new.scheduled_start is distinct from old.scheduled_start
      or new.duration_minutes is distinct from old.duration_minutes or new.title is distinct from old.title
      or new.kind is distinct from old.kind or new.location is distinct from old.location) then
    perform webhook_emit(new.tenant_id, 'live_session.changed', 'live-sessions/' || new.id, data);
  end if;
  return null;
end
$$;
create trigger webhook_live_sessions after insert or update on live_sessions for each row execute function webhook_live_sessions();
