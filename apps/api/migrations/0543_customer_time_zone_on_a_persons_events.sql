-- deploy: expand (ADR 0535)
alter table orders add column if not exists customer_time_zone text not null default 'Europe/Paris';
alter table course_orders add column if not exists customer_time_zone text not null default 'Europe/Paris';
alter table course_offer_purchases add column if not exists customer_time_zone text not null default 'Europe/Paris';
alter table premium_subscriptions add column if not exists customer_time_zone text not null default 'Europe/Paris';
alter table premium_terminations add column if not exists customer_time_zone text not null default 'Europe/Paris';
alter table data_requests add column if not exists customer_time_zone text not null default 'Europe/Paris';
create or replace function person_time_zone(p_account uuid, p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(a.time_zone, a.detected_time_zone, t.time_zone)
  from (select coalesce(p_account, (select u.account_id from users u where u.id = p_user)) as account_id,
               (select u.tenant_id from users u where u.id = p_user) as user_tenant) x
  left join accounts a on a.id = x.account_id
  left join tenants t on t.id = coalesce(x.user_tenant, a.tenant_id)
$$;
revoke all on function person_time_zone(uuid, uuid) from public;
create or replace function keep_customer_time_zone() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  acc uuid;
  usr uuid;
  r jsonb := to_jsonb(new);
begin
  if (r ->> 'account_id') ~ '^[0-9a-f-]{36}$' then acc := (r ->> 'account_id')::uuid; end if;
  if (r ->> 'user_id') ~ '^[0-9a-f-]{36}$' then usr := (r ->> 'user_id')::uuid; end if;
  new.customer_time_zone := coalesce(person_time_zone(acc, usr), new.customer_time_zone);
  return new;
end $$;
revoke all on function keep_customer_time_zone() from public;

create trigger orders_customer_time_zone before insert on orders
  for each row execute function keep_customer_time_zone();
create trigger course_orders_customer_time_zone before insert on course_orders
  for each row execute function keep_customer_time_zone();
create trigger course_offer_purchases_customer_time_zone before insert on course_offer_purchases
  for each row execute function keep_customer_time_zone();
create trigger premium_subscriptions_customer_time_zone before insert on premium_subscriptions
  for each row execute function keep_customer_time_zone();
create trigger premium_terminations_customer_time_zone before insert on premium_terminations
  for each row execute function keep_customer_time_zone();
create trigger data_requests_customer_time_zone before insert on data_requests
  for each row execute function keep_customer_time_zone();

comment on column orders.customer_time_zone is 'The buyer''s zone when they ordered (ADR 0535, stage 2).';
comment on column course_orders.customer_time_zone is 'The buyer''s zone when they ordered (ADR 0535, stage 2).';
comment on column course_offer_purchases.customer_time_zone is 'The buyer''s zone when they bought (ADR 0535, stage 2).';
comment on column premium_subscriptions.customer_time_zone is
  'The person''s zone when they subscribed: the trial ends at the end of a day there (ADR 0535, stage 2).';
comment on column premium_terminations.customer_time_zone is 'The person''s zone when they declared it (ADR 0535, stage 2).';
comment on column data_requests.customer_time_zone is
  'The requesting person''s zone: the answer''s deadline is named there (ADR 0535, stage 2).';
