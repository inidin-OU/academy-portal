
alter table users add column roles text[] not null default '{student}'
  constraint users_roles_check check (
    cardinality(roles) between 1 and 5
    and roles <@ array['org_admin', 'trainer', 'mentor', 'mentee', 'student']::text[]
  );

update users set roles = case role
  when 'owner' then '{org_admin}'::text[]
  when 'admin' then '{org_admin}'::text[]
  when 'instructor' then '{trainer}'::text[]
  else '{student}'::text[]
end;
update users u set roles = u.roles || '{mentor}'::text[]
where not 'mentor' = any(u.roles)
  and (exists (select 1 from mentor_profiles p where p.user_id = u.id)
    or exists (select 1 from mentoring_workspaces w where w.mentor_id = u.id)
    or exists (select 1 from bookings b where b.mentor_id = u.id));

update users u set roles = u.roles || '{mentee}'::text[]
where not 'mentee' = any(u.roles)
  and (exists (select 1 from mentoring_workspaces w where w.mentee_id = u.id)
    or exists (select 1 from bookings b where b.learner_id = u.id));

create or replace function users_legacy_role() returns trigger language plpgsql as $$
begin
  new.role := case
    when 'org_admin' = any(new.roles) then 'admin'
    when 'trainer' = any(new.roles) then 'instructor'
    else 'learner'
  end;
  return new;
end
$$;
create trigger users_legacy_role before insert or update of roles on users
  for each row execute function users_legacy_role();
create or replace function users_keep_an_admin() returns trigger language plpgsql as $$
begin
  if not ('org_admin' = any(old.roles) and old.erased_at is null) then return null; end if;
  if tg_op = 'UPDATE' and 'org_admin' = any(new.roles) and new.erased_at is null then return null; end if;
  if not exists (select 1 from tenants where id = old.tenant_id) then return null; end if;
  if not exists (select 1 from users where tenant_id = old.tenant_id and 'org_admin' = any(roles) and erased_at is null) then
    raise exception 'an organisation needs at least one administrator' using errcode = 'AC001';
  end if;
  return null;
end
$$;
create constraint trigger users_keep_an_admin after update or delete on users
  deferrable initially deferred
  for each row execute function users_keep_an_admin();
create or replace function roles_can(p_roles text[], p_permission text) returns boolean
language sql immutable as $$
  select p_roles && case p_permission
    when 'learn' then array['org_admin', 'trainer', 'mentor', 'mentee', 'student']
    when 'teach' then array['org_admin', 'trainer']
    when 'mentor' then array['mentor']
    when 'manageOrg' then array['org_admin']
    when 'manageKeys' then array['org_admin']
    else array[]::text[]
  end
$$;
