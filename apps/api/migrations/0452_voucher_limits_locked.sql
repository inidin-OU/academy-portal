create or replace function platform_voucher_use_guard() returns trigger language plpgsql as $$
declare
  cap int;
  used int;
  mine int;
begin
  perform pg_advisory_xact_lock(hashtext('platform-voucher:' || new.voucher_id::text));
  select max_redemptions into cap from platform_vouchers where id = new.voucher_id;
  select count(*),
         count(*) filter (where case when new.tenant_id is not null then r.tenant_id = new.tenant_id else r.account_id = new.account_id end)
    into used, mine
  from platform_voucher_redemptions r
  where r.voucher_id = new.voucher_id and (r.way = 'later' or case r.kind
    when 'premium' then exists (select 1 from premium_subscriptions t where t.id = r.target_id and (t.status not in ('pending', 'expired') or t.created_at > now() - interval '1 hour'))
    when 'organisation_plan' then exists (select 1 from organisation_subscriptions t where t.id = r.target_id and (t.status not in ('pending', 'expired') or t.created_at > now() - interval '1 hour'))
    when 'course_request' then exists (select 1 from course_orders t where t.id = r.target_id and (t.status not in ('pending', 'expired', 'failed') or t.created_at > now() - interval '1 hour'))
    when 'point_pack' then exists (select 1 from point_pack_orders t where t.id = r.target_id and (t.status not in ('pending', 'expired', 'failed') or t.created_at > now() - interval '1 hour'))
  end);
  if mine > 0 then raise exception 'voucher_redeemed' using errcode = 'AC005'; end if;
  if cap is not null and used >= cap then raise exception 'voucher_used_up' using errcode = 'AC005'; end if;
  return new;
end $$;
create trigger platform_voucher_redemptions_use_guard before insert on platform_voucher_redemptions
  for each row execute function platform_voucher_use_guard();
create or replace function voucher_use_guard() returns trigger language plpgsql as $$
declare
  cap int;
  used int;
begin
  if tg_op = 'UPDATE' and new.voucher_id is not distinct from old.voucher_id then return new; end if;
  perform pg_advisory_xact_lock(hashtext('voucher:' || new.voucher_id::text));
  select max_redemptions into cap from vouchers where id = new.voucher_id;
  if cap is null then return new; end if;
  select (select count(*) from orders o where o.voucher_id = new.voucher_id and (o.status = 'paid' or (o.status = 'pending' and o.created_at > now() - interval '1 hour')))
       + (select count(*) from course_offer_purchases p where p.voucher_id = new.voucher_id and (p.status in ('active', 'cancelled', 'refunded') or (p.status = 'pending' and p.created_at > now() - interval '1 hour')))
    into used;
  if used >= cap then raise exception 'voucher_used_up' using errcode = 'AC005'; end if;
  return new;
end $$;
create trigger orders_voucher_use_guard before insert or update of voucher_id on orders
  for each row when (new.voucher_id is not null) execute function voucher_use_guard();
create trigger course_offer_purchases_voucher_use_guard before insert or update of voucher_id on course_offer_purchases
  for each row when (new.voucher_id is not null) execute function voucher_use_guard();
