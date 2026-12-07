-- deploy: expand (ADR 0535)
alter table organisation_switch_requests add column customer_time_zone text not null default 'Europe/Paris';
alter table organisation_erasures add column customer_time_zone text not null default 'Europe/Paris';
alter table organisation_addon_orders add column customer_time_zone text not null default 'Europe/Paris';

create function organisation_addon_order_zone() returns trigger language plpgsql as $$
begin
  new.customer_time_zone := coalesce((select t.time_zone from tenants t where t.id = new.tenant_id), new.customer_time_zone);
  return new;
end $$;
create trigger organisation_addon_orders_zone before insert on organisation_addon_orders
  for each row execute function organisation_addon_order_zone();

comment on column organisation_switch_requests.customer_time_zone is
  'The organisation''s zone when it asked to switch (ADR 0535, stage 2): its dates count there.';
comment on column organisation_erasures.customer_time_zone is
  'The organisation''s zone of the erasure''s basis (ADR 0535, stage 2): the mails name its dates there.';
comment on column organisation_addon_orders.customer_time_zone is
  'The organisation''s zone when it ordered (ADR 0535, stage 2).';
