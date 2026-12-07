-- deploy: expand
create or replace function public.console_active_learners(p_tenants uuid[], p_from timestamptz, p_to timestamptz)
returns table (tenant_id uuid, learners int)
language sql stable security definer set search_path = pg_catalog, public as $$
  select a.tenant_id, count(distinct a.user_id)::int from (
    select x.tenant_id, x.user_id from xapi_statements x where x.tenant_id = any(p_tenants) and x.stored_at >= p_from and x.stored_at < p_to
    union select q.tenant_id, q.user_id from quiz_attempts q where q.tenant_id = any(p_tenants) and q.created_at >= p_from and q.created_at < p_to
    union select l.tenant_id, l.user_id from lo_progress l where l.tenant_id = any(p_tenants) and l.updated_at >= p_from and l.updated_at < p_to
    union select s.tenant_id, s.user_id from assignment_submissions s where s.tenant_id = any(p_tenants) and s.submitted_at >= p_from and s.submitted_at < p_to
    union select e.tenant_id, e.user_id from live_attendance_events e where e.tenant_id = any(p_tenants) and e.occurred_at >= p_from and e.occurred_at < p_to
    union select c.tenant_id, c.user_id from scorm_attempts c where c.tenant_id = any(p_tenants) and c.updated_at >= p_from and c.updated_at < p_to
    union select r.tenant_id, r.user_id from package_registrations r where r.tenant_id = any(p_tenants) and r.created_at >= p_from and r.created_at < p_to
  ) a where a.user_id is not null group by a.tenant_id
$$;
create or replace function public.console_media_bytes(p_tenants uuid[])
returns table (tenant_id uuid, bytes numeric)
language sql stable security definer set search_path = pg_catalog, public as $$
  select x.tenant_id, sum(x.b) from (
    select v.tenant_id, v.size_bytes::numeric as b from video_assets v where v.tenant_id = any(p_tenants)
    union all select f.tenant_id, f.size_bytes from course_files f where f.tenant_id = any(p_tenants)
    union all select d.tenant_id, d.size_bytes from diagram_files d where d.tenant_id = any(p_tenants)
    union all select l.tenant_id, l.size_bytes from live_session_files l where l.tenant_id = any(p_tenants)
    union all select m.tenant_id, m.size_bytes from mentoring_files m where m.tenant_id = any(p_tenants)
    union all select s.tenant_id, s.bytes from scorm_packages s where s.tenant_id = any(p_tenants)
    union all select p.tenant_id, p.bytes from learning_packages p where p.tenant_id = any(p_tenants)
    union all select a.tenant_id, coalesce(a.file_size, 0) from assignment_submissions a where a.tenant_id = any(p_tenants)
    union all select sp.tenant_id, coalesce(ca.bytes, ca.reserved_bytes) from creative_assets ca
      join creative_artifacts ar on ar.id = ca.artifact_id join creative_spaces sp on sp.id = ar.space_id where sp.tenant_id = any(p_tenants)
  ) x group by x.tenant_id
$$;
create or replace function public.console_learning_totals()
returns table (enrollments int, lessons_completed int)
language sql stable security definer set search_path = pg_catalog, public as $$
  select (select count(*) from course_enrollments where status = 'active')::int,
         (select count(*) from lo_progress where status = 'completed')::int
$$;

create or replace function public.console_learning_weeks()
returns table (week_start timestamptz, active_learners int, lessons_completed int)
language sql stable security definer set search_path = pg_catalog, public as $$
  with w as (select generate_series(date_trunc('week', now()) - interval '11 weeks', date_trunc('week', now()), interval '1 week') as start)
  select w.start,
    (select count(distinct p.user_id) from lo_progress p where p.updated_at >= w.start and p.updated_at < w.start + interval '1 week')::int,
    (select count(*) from lo_progress p where p.completed_at >= w.start and p.completed_at < w.start + interval '1 week')::int
  from w order by w.start
$$;
create or replace function public.console_lab_old_own_projects()
returns table (tenant_id uuid, projects int, bytes numeric, in_session int)
language sql stable security definer set search_path = pg_catalog, public as $$
  with p as (
    select lp.id, lp.tenant_id,
      octet_length(lp.files::text)::numeric + coalesce((select sum(s.bytes) from lab_project_states s where s.project_id = lp.id), 0) as b
    from lab_projects lp
    where lp.tenant_id is not null and lp.task_id is null and lp.probe_of is null
      and lp.created_at < coalesce((select applied_at from schema_migrations where name = '0263_lab_org_limits.sql'), now())
  )
  select p.tenant_id, count(*)::int,
    sum(p.b),
    count(*) filter (where exists (select 1 from lab_sessions s where s.project_id = p.id and s.status in ('starting', 'running', 'stopping')))::int
  from p group by p.tenant_id
$$;
create or replace function public.console_account_has_password(p_account uuid)
returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (select 1 from accounts where id = p_account and password_hash is not null)
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'console_active_learners(uuid[], timestamptz, timestamptz)', 'console_media_bytes(uuid[])', 'console_learning_totals()',
    'console_learning_weeks()', 'console_lab_old_own_projects()', 'console_account_has_password(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public', f);
  end loop;
end $$;
alter table public.support_tickets enable row level security;
alter table public.support_ticket_messages enable row level security;
alter table public.support_ticket_events enable row level security;
alter table public.support_ticket_files enable row level security;
create or replace function public.console_course_orders()
returns table (id uuid, account_id uuid, tenant_id uuid, size text, pay text, points int, amount_cents int, currency text, status text,
  course_id uuid, created_at timestamptz, paid_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public as $$
  select o.id, o.account_id, o.tenant_id, o.size, o.pay, o.points, o.amount_cents, o.currency, o.status, o.course_id, o.created_at, o.paid_at
  from course_orders o
$$;

create or replace function public.console_live_sessions()
returns table (id uuid, tenant_id uuid, title text, status text, host_id uuid, scheduled_start timestamptz, duration_minutes int, started_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public as $$
  select s.id, s.tenant_id, s.title, s.status, s.host_id, s.scheduled_start, s.duration_minutes, s.started_at from live_sessions s
$$;

revoke all on function public.console_course_orders() from public;
revoke all on function public.console_live_sessions() from public;
create or replace function public.console_ticket_number(p_ticket uuid)
returns bigint
language sql stable security definer set search_path = pg_catalog, public as $$
  select number from support_tickets where id = p_ticket
$$;

revoke all on function public.console_ticket_number(uuid) from public;
