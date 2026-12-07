-- deploy: expand (ADR 0552)
create or replace function put_entries_on_commission_invoice() returns trigger
language plpgsql security definer set search_path = public, platform, pg_temp as $$
declare
  since timestamptz := '-infinity';
begin
  if new.corrects_id is not null then
    select coalesce(case when jsonb_typeof(value) = 'string' then (value #>> '{}')::timestamptz end, '-infinity')
      into since from platform_settings where key = 'commissionCorrectionsFrom';
    since := coalesce(since, '-infinity');
  end if;
  update public.marketplace_entries e set commission_invoice_id = new.id
    from public.orders o
    where o.id = e.order_id and o.sale_model = 'agency'
      and e.tenant_id = new.tenant_id and e.commission_cents <> 0 and e.commission_invoice_id is null
      and e.occurred_at >= new.period_start and e.occurred_at < new.period_end
      and e.created_at >= since;
  return null;
end $$;
revoke all on function put_entries_on_commission_invoice() from public;
