
alter table ai_models add column role text check (role in ('reasoning', 'standard', 'fast', 'embeddings'));
update ai_models set role = case
  when kind = 'embeddings' then 'embeddings'
  when size = 'large' then 'reasoning'
  when size = 'small' then 'fast'
  else 'standard' end;
delete from ai_models m using (
  select id, row_number() over (
    partition by connection_id, role
    order by (select min(r.position) from ai_routes r where r.model_id = x.id) nulls last, created_at, id
  ) as n
  from ai_models x
) ranked
where m.id = ranked.id and ranked.n > 1;

alter table ai_models alter column role set not null;
alter table ai_models drop constraint if exists ai_models_connection_id_kind_model_key;
alter table ai_models add constraint ai_models_connection_role_key unique (connection_id, role);
alter table ai_models drop column size;
delete from ai_routes r using ai_scope_settings s
where r.purpose <> 'chat.default' and r.purpose <> 'embeddings' and s.mode = 'single'
  and r.tenant_id is not distinct from s.tenant_id;

create table ai_task_routes (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid references tenants (id) on delete cascade,
  purpose        text not null check (purpose ~ '^[a-z][a-z_.]{1,60}$'),
  position       smallint not null check (position between 0 and 9),
  connection_id  uuid not null references ai_connections (id) on delete cascade
);
create unique index ai_task_routes_slot_idx on ai_task_routes (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), purpose, position);
create index ai_task_routes_connection_idx on ai_task_routes (connection_id);
alter table ai_task_routes enable row level security;
create policy tenant_isolation on ai_task_routes
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on ai_task_routes to academy_app;
insert into ai_task_routes (tenant_id, purpose, position, connection_id)
select tenant_id, purpose, (row_number() over (partition by tenant_id, purpose order by first) - 1)::smallint, connection_id
from (
  select r.tenant_id, r.purpose, m.connection_id, min(r.position) as first
  from ai_routes r join ai_models m on m.id = r.model_id
  group by r.tenant_id, r.purpose, m.connection_id
) t;

drop table ai_routes;
alter table ai_scope_settings drop column mode;
