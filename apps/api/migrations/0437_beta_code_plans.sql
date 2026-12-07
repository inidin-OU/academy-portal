
alter table beta_codes
  add column plan text not null default 'enterprise' references pricing_plans (key),
  add column plan_until date;
alter table organisation_plans add column beta boolean not null default false;
grant insert on organisation_plans to academy_app;
insert into organisation_plans (tenant_id, plan, note, beta)
select b.tenant_id, 'enterprise', 'Closed beta', true
from beta_codes b
where b.used_for = 'organisation' and b.tenant_id is not null
on conflict (tenant_id) do nothing;
