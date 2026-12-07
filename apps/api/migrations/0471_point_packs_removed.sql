-- deploy: contract (the code before ADR 0437 still reads point_pack_orders: deploy the new code first)

do $$
begin
  if exists (select 1 from point_pack_orders) then
    raise exception 'point_pack_orders is not empty: refund or move the packs first (ADR 0437)';
  end if;
  if exists (select 1 from course_point_lots where source = 'pack') then
    raise exception 'course_point_lots holds points of a pack: refund or move them first (ADR 0437)';
  end if;
  if exists (select 1 from platform_vouchers where applies_to = 'point_pack') or exists (select 1 from platform_voucher_redemptions where kind = 'point_pack') then
    raise exception 'a platform voucher is for packs of points: revoke it first (ADR 0437)';
  end if;
  if exists (select 1 from platform_payments where kind = 'point_pack') or exists (select 1 from accounting_archive where source = 'point_pack_orders') then
    raise exception 'a payment of a pack of points is recorded: keep the pack tables (ADR 0437)';
  end if;
end $$;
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
    when 'points' then true
  end);
  if mine > 0 then raise exception 'voucher_redeemed' using errcode = 'AC005'; end if;
  if cap is not null and used >= cap then raise exception 'voucher_used_up' using errcode = 'AC005'; end if;
  return new;
end $$;

drop table point_pack_orders;

alter table course_point_lots drop constraint course_point_lots_source_check;
alter table course_point_lots add constraint course_point_lots_source_check check (source in ('pro_month', 'refund', 'voucher', 'goodwill'));

alter table platform_vouchers drop constraint platform_vouchers_applies_to_check;
alter table platform_vouchers add constraint platform_vouchers_applies_to_check
  check (applies_to in ('all', 'premium', 'organisation_plan', 'course_request', 'points'));
alter table platform_voucher_redemptions drop constraint platform_voucher_redemptions_kind_check;
alter table platform_voucher_redemptions add constraint platform_voucher_redemptions_kind_check
  check (kind in ('premium', 'organisation_plan', 'course_request', 'points'));

alter table platform_payments drop constraint platform_payments_kind_check;
alter table platform_payments add constraint platform_payments_kind_check
  check (kind in ('premium', 'organisation_plan', 'organisation_addon', 'course_order', 'course_feature', 'organisation_sale', 'other'));
do $$
declare
  c text;
begin
  select conname into c from pg_constraint
  where conrelid = 'accounting_archive'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%point_pack_orders%';
  if c is not null then
    execute format('alter table accounting_archive drop constraint %I', c);
  end if;
end $$;
alter table accounting_archive add constraint accounting_archive_source_check check (source in ('marketplace_invoices', 'marketplace_commission_invoices',
  'marketplace_payouts', 'marketplace_entries', 'orders', 'course_offer_payments', 'course_orders', 'course_feature_orders'));
