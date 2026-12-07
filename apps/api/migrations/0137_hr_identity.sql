alter table hr_connections add column identity_owned_fields text[] not null default '{}'
  check (identity_owned_fields <@ array['firstName','lastName','email']::text[]);
alter table users add column identity_field_sources jsonb not null default '{}';
create table hr_identity_pending (
  user_id uuid primary key references users(id) on delete cascade,
  tenant_id uuid not null references tenants(id) on delete cascade,
  account_id uuid not null references accounts(id) on delete cascade,
  revoke_before bigint not null
);
alter table hr_identity_pending enable row level security;
create policy tenant_isolation on hr_identity_pending
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on hr_identity_pending to academy_app;
create index hr_identity_pending_account_idx on hr_identity_pending(account_id);

create function hr_identity_problem(p_user uuid, p_email text) returns text
language plpgsql security definer set search_path = public as $$
declare t uuid := nullif(current_setting('app.tenant_id', true), '')::uuid; u users; a accounts;
begin
  select * into u from users where id = p_user and tenant_id = t and not external and erased_at is null;
  if not found then return 'hr_identity_scope'; end if;
  select * into a from accounts where id = u.account_id and tenant_id = t;
  if not found then return 'hr_identity_scope'; end if;
  if p_email is not null and p_email is distinct from u.email then
    if not exists (select 1 from sso_domains where tenant_id = t and verified_at is not null
      and domain = split_part(lower(p_email), '@', 2)) then return 'domain_not_proven'; end if;
    if exists (select 1 from users where tenant_id = t and email = p_email and id <> u.id)
      or exists (select 1 from accounts where tenant_id = t and email = p_email and id <> a.id)
      then return 'user_exists'; end if;
  end if;
  return null;
end $$;
revoke all on function hr_identity_problem(uuid,text) from public;
grant execute on function hr_identity_problem(uuid,text) to academy_app;

create function hr_write_identity(p_user uuid, p_values jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare t uuid := nullif(current_setting('app.tenant_id', true), '')::uuid;
  u users; owned text[]; problem text; v_first text; v_last text; v_email text; sources jsonb; f text;
begin
  perform 1 from tenants where id = t for update;
  select * into u from users where id = p_user and tenant_id = t and not external and erased_at is null for update;
  if not found then raise exception 'HR identity is outside this organisation' using errcode = 'AC004'; end if;
  select identity_owned_fields into owned from hr_connections where tenant_id = t;
  for f in select jsonb_object_keys(p_values) loop
    if not (f = any(coalesce(owned,'{}'))) or jsonb_typeof(p_values->f) <> 'string' then
      raise exception 'HR identity field is not selected' using errcode = 'AC004';
    end if;
  end loop;
  v_first := coalesce(p_values->>'firstName',u.first_name);
  v_last := coalesce(p_values->>'lastName',u.last_name);
  v_email := coalesce(p_values->>'email',u.email);
  if length(v_first) not between 1 and 60 or length(v_last) > 60 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    then raise exception 'HR identity is invalid' using errcode = 'AC004'; end if;
  problem := hr_identity_problem(p_user,v_email);
  if problem is not null then raise exception '%',problem using errcode = 'AC004'; end if;
  sources := u.identity_field_sources;
  for f in select jsonb_object_keys(p_values) loop
    if sources->f->>'source' is distinct from 'hr'
      or (f='firstName' and v_first is distinct from u.first_name)
      or (f='lastName' and v_last is distinct from u.last_name)
      or (f='email' and v_email is distinct from u.email) then
      sources := sources || jsonb_build_object(f,jsonb_build_object('source','hr','updatedAt',clock_timestamp()));
    end if;
  end loop;
  perform set_config('app.hr_identity_write','on',true);
  update accounts set name = btrim(v_first || ' ' || v_last), email = v_email where id = u.account_id and tenant_id = t;
  update users set first_name=v_first,last_name=v_last,name=btrim(v_first || ' ' || v_last),
    email=v_email,identity_field_sources=sources where id=u.id;
  perform set_config('app.hr_identity_write','off',true);
  if v_email is distinct from u.email then
    delete from auth_tokens where user_id=u.id or account_id=u.account_id;
    insert into hr_identity_pending (user_id,tenant_id,account_id,revoke_before)
      values(u.id,t,u.account_id,floor(extract(epoch from clock_timestamp()))::bigint+1)
      on conflict(user_id) do update set revoke_before=excluded.revoke_before;
  end if;
end $$;
revoke all on function hr_write_identity(uuid,jsonb) from public;
grant execute on function hr_write_identity(uuid,jsonb) to academy_app;
create function protect_hr_identity() returns trigger language plpgsql as $$
declare owned text[]; source text; f text; fields text[] := '{}';
begin
  if new.erased_at is not null or old.external or current_setting('app.hr_identity_write',true) = 'on' then return new; end if;
  select identity_owned_fields into owned from hr_connections where tenant_id=old.tenant_id and enabled and confirmed_at is not null;
  if ('firstName'=any(owned) and new.first_name is distinct from old.first_name)
    or ('lastName'=any(owned) and new.last_name is distinct from old.last_name)
    or ('email'=any(owned) and new.email is distinct from old.email) then
    raise exception 'These identity fields are managed by HR' using errcode = 'AC003';
  end if;
  source := case when current_setting('app.identity_source',true)='scim' then 'scim' else 'manual' end;
  if new.first_name is distinct from old.first_name then fields:=array_append(fields,'firstName'); end if;
  if new.last_name is distinct from old.last_name then fields:=array_append(fields,'lastName'); end if;
  if new.email is distinct from old.email then fields:=array_append(fields,'email'); end if;
  foreach f in array fields loop
    new.identity_field_sources := new.identity_field_sources || jsonb_build_object(f,jsonb_build_object('source',source,'updatedAt',clock_timestamp()));
  end loop;
  return new;
end $$;
create trigger zz_protect_hr_identity before update on users for each row execute function protect_hr_identity();

