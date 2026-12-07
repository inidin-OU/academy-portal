create or replace function role_can(p_role text, p_permission text) returns boolean
language sql immutable as $$
  select case p_permission
    when 'learn' then p_role in ('learner', 'instructor', 'admin', 'owner')
    when 'teach' then p_role in ('instructor', 'admin', 'owner')
    when 'mentor' then p_role in ('instructor', 'admin', 'owner')
    when 'manageOrg' then p_role in ('admin', 'owner')
    when 'manageKeys' then p_role = 'owner'
    else false
  end
$$;
