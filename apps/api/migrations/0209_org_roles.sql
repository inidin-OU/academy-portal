
alter table users drop constraint users_roles_check;
alter table users add constraint users_roles_check check (
  cardinality(roles) between 1 and 8
  and roles <@ array['global_admin', 'org_admin', 'accounting', 'hr', 'trainer', 'mentor', 'mentee', 'student']::text[]
);
create or replace function roles_can(p_roles text[], p_permission text) returns boolean
language sql immutable as $$
  select p_roles && case p_permission
    when 'learn' then array['global_admin', 'org_admin', 'accounting', 'hr', 'trainer', 'mentor', 'mentee', 'student']
    when 'teach' then array['trainer']
    when 'mentor' then array['mentor']
    when 'manageOrg' then array['global_admin', 'org_admin']
    when 'manageKeys' then array['global_admin', 'org_admin']
    when 'manageFinance' then array['global_admin', 'accounting']
    when 'manageHr' then array['global_admin', 'hr']
    when 'grantRoles' then array['global_admin']
    else array[]::text[]
  end
$$;

create or replace function users_legacy_role() returns trigger language plpgsql as $$
begin
  new.role := case
    when new.roles && array['global_admin', 'org_admin'] then 'admin'
    when 'trainer' = any(new.roles) then 'instructor'
    else 'learner'
  end;
  return new;
end
$$;
create or replace function users_keep_an_admin() returns trigger language plpgsql as $$
begin
  if not ('global_admin' = any(old.roles) and old.erased_at is null) then return null; end if;
  if tg_op = 'UPDATE' and 'global_admin' = any(new.roles) and new.erased_at is null then return null; end if;
  if not exists (select 1 from tenants where id = old.tenant_id) then return null; end if;
  if not exists (select 1 from users where tenant_id = old.tenant_id and 'global_admin' = any(roles) and erased_at is null) then
    raise exception 'an organisation needs at least one global administrator' using errcode = 'AC001';
  end if;
  return null;
end
$$;
alter table users add column global_admin_since timestamptz;

create or replace function users_admin_since() returns trigger language plpgsql as $$
declare
  duty constant text[] := array['global_admin', 'org_admin', 'accounting', 'hr'];
begin
  if new.roles && duty then
    if tg_op = 'INSERT' or not (old.roles && duty) then
      new.admin_since := now();
    end if;
  else
    new.admin_since := null;
  end if;
  if 'global_admin' = any(new.roles) then
    if tg_op = 'INSERT' or not ('global_admin' = any(old.roles)) then
      new.global_admin_since := now();
    end if;
  else
    new.global_admin_since := null;
  end if;
  return new;
end $$;
update users u set roles = array_replace(u.roles, 'org_admin', 'global_admin')
where u.id in (
  select distinct on (tenant_id) id from users
  where 'org_admin' = any(roles) and erased_at is null and not external
  order by tenant_id, created_at, id
);
create or replace function can_read_external_training(person uuid) returns boolean language sql stable as $$
  select current_setting('app.system', true) = 'on' or exists (
    select 1 from users a where a.id = nullif(current_setting('app.user_id', true), '')::uuid
      and a.tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
      and not a.external and a.erased_at is null and a.suspended_at is null
      and (a.id = person or roles_can(a.roles, 'manageHr') or person in (select user_id from managed_training_users(a.id)))
  );
$$;
