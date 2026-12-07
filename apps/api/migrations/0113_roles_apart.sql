create or replace function roles_can(p_roles text[], p_permission text) returns boolean
language sql immutable as $$
  select p_roles && case p_permission
    when 'learn' then array['org_admin', 'trainer', 'mentor', 'mentee', 'student']
    when 'teach' then array['trainer']
    when 'mentor' then array['mentor']
    when 'manageOrg' then array['org_admin']
    when 'manageKeys' then array['org_admin']
    else array[]::text[]
  end
$$;
update users u set roles = array_append(u.roles, 'trainer')
where 'org_admin' = any(u.roles) and not 'trainer' = any(u.roles) and not u.roles && array['student', 'mentee']
  and u.erased_at is null
  and (exists (select 1 from courses c where c.created_by = u.id)
    or exists (select 1 from live_sessions l where l.host_id = u.id)
    or exists (select 1 from presentations p where p.created_by = u.id)
    or exists (select 1 from whiteboards w where w.created_by = u.id)
    or exists (select 1 from diagrams d where d.created_by = u.id));
