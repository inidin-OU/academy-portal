
alter table users add column admin_since timestamptz;
update users set admin_since = now() where 'org_admin' = any(roles) and erased_at is null;

create function users_admin_since() returns trigger language plpgsql as $$
begin
  if 'org_admin' = any(new.roles) then
    if tg_op = 'INSERT' or not ('org_admin' = any(old.roles)) then
      new.admin_since := now();
    end if;
  else
    new.admin_since := null;
  end if;
  return new;
end $$;

create trigger users_admin_since before insert or update of roles on users
  for each row execute function users_admin_since();
