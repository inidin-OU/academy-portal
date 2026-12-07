
alter table users add column roles_changed_at timestamptz;

create function users_roles_changed() returns trigger language plpgsql as $$
begin
  if new.roles is distinct from old.roles then
    new.roles_changed_at := now();
  end if;
  return new;
end $$;

create trigger users_roles_changed before update of roles on users
  for each row execute function users_roles_changed();

update users set roles_changed_at = now() where 'global_admin' = any(roles) and erased_at is null;
