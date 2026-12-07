alter table users add column first_name text, add column last_name text;

update users set
  first_name = case when btrim(name) ~ '\s' then regexp_replace(btrim(name), '\s+\S+$', '') else btrim(name) end,
  last_name = case when btrim(name) ~ '\s' then substring(btrim(name) from '\S+$') else '' end;
alter table users alter column first_name set not null, alter column last_name set not null;

create function users_split_name() returns trigger language plpgsql as $$
begin
  if (tg_op = 'INSERT' and new.first_name is null)
     or (tg_op = 'UPDATE' and new.name is distinct from old.name
         and new.first_name is not distinct from old.first_name and new.last_name is not distinct from old.last_name) then
    if btrim(new.name) ~ '\s' then
      new.first_name := regexp_replace(btrim(new.name), '\s+\S+$', '');
      new.last_name := substring(btrim(new.name) from '\S+$');
    else
      new.first_name := btrim(new.name);
      new.last_name := '';
    end if;
  end if;
  return new;
end $$;

create trigger users_split_name before insert or update on users
  for each row execute function users_split_name();


create table learner_profiles (
  user_id     uuid primary key references users (id) on delete cascade,
  tenant_id   uuid not null references tenants (id) on delete cascade,
  level       text check (level in ('beginner', 'intermediate', 'advanced', 'expert')),
  interests   text not null default '',
  background  text not null default '',
  updated_at  timestamptz not null default now()
);
alter table learner_profiles enable row level security;
create policy tenant_isolation on learner_profiles
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on learner_profiles to academy_app;
