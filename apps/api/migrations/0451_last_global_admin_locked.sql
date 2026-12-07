create or replace function users_keep_an_admin() returns trigger language plpgsql as $$
begin
  if not ('global_admin' = any(old.roles) and old.erased_at is null) then return null; end if;
  if tg_op = 'UPDATE' and 'global_admin' = any(new.roles) and new.erased_at is null then return null; end if;
  if not exists (select 1 from tenants where id = old.tenant_id) then return null; end if;
  perform pg_advisory_xact_lock(hashtext('global-admins:' || old.tenant_id::text));
  if not exists (select 1 from users where tenant_id = old.tenant_id and 'global_admin' = any(roles) and erased_at is null) then
    raise exception 'an organisation needs at least one global administrator' using errcode = 'AC001';
  end if;
  return null;
end
$$;
