
create table organisation_profiles (
  tenant_id     uuid primary key references tenants (id) on delete cascade,
  published     boolean not null default false,
  published_at  timestamptz,
  tagline       text not null default '' check (length(tagline) <= 300),
  about         text not null default '' check (length(about) <= 5000),
  logo_key      text,
  website       text,
  email         text,
  phone         text,
  links         jsonb not null default '[]',
  updated_at    timestamptz not null default now()
);
alter table organisation_profiles enable row level security;
create policy tenant_isolation on organisation_profiles
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on organisation_profiles to academy_app;
insert into organisation_profiles (tenant_id, published, published_at)
select t.id, true, now() from tenants t
where exists (select 1 from courses c where c.tenant_id = t.id and c.status = 'published' and c.listed_publicly);
alter table trainer_profiles add column featured_position int;
update trainer_profiles t set featured_position = r.n
from (
  select t.user_id, row_number() over (partition by t.tenant_id order by u.name) as n
  from trainer_profiles t join users u on u.id = t.user_id
  where t.listed
) r
where r.user_id = t.user_id;
