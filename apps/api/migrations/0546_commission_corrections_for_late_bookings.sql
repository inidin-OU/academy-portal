-- deploy: expand (ADR 0552)
alter table marketplace_commission_invoices
  add column if not exists corrects_id uuid references marketplace_commission_invoices (id);
alter table marketplace_commission_invoices drop constraint if exists marketplace_commission_invoices_tenant_id_month_key;
create unique index if not exists marketplace_commission_invoices_month
  on marketplace_commission_invoices (tenant_id, month) where corrects_id is null;
create index if not exists marketplace_commission_invoices_corrects
  on marketplace_commission_invoices (corrects_id) where corrects_id is not null;
alter table marketplace_entries
  add column if not exists commission_invoice_id uuid references marketplace_commission_invoices (id) on delete set null;
create index if not exists marketplace_entries_commission_invoice on marketplace_entries (commission_invoice_id);
create or replace function put_entries_on_commission_invoice() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  since timestamptz := '-infinity';
begin
  if new.corrects_id is not null then
    select coalesce(case when jsonb_typeof(value) = 'string' then (value #>> '{}')::timestamptz end, '-infinity')
      into since from platform_settings where key = 'commissionCorrectionsFrom';
    since := coalesce(since, '-infinity');
  end if;
  update marketplace_entries e set commission_invoice_id = new.id
    from orders o
    where o.id = e.order_id and o.sale_model = 'agency'
      and e.tenant_id = new.tenant_id and e.commission_cents <> 0 and e.commission_invoice_id is null
      and e.occurred_at >= new.period_start and e.occurred_at < new.period_end
      and e.created_at >= since;
  return null;
end $$;
revoke all on function put_entries_on_commission_invoice() from public;
drop trigger if exists marketplace_commission_invoices_entries on marketplace_commission_invoices;
create trigger marketplace_commission_invoices_entries after insert on marketplace_commission_invoices
  for each row execute function put_entries_on_commission_invoice();
with entries as (
  select i.id as invoice_id, i.gross_cents, e.id as entry_id, e.commission_cents, e.created_at <= i.issued_at as early,
    e.commission_invoice_id is null as open
  from marketplace_commission_invoices i
  join marketplace_entries e on e.tenant_id = i.tenant_id and e.commission_cents <> 0
    and (e.commission_invoice_id is null or e.commission_invoice_id = i.id)
    and e.occurred_at >= i.period_start and e.occurred_at < i.period_end
  join orders o on o.id = e.order_id and o.sale_model = 'agency'
  where i.corrects_id is null
),
fitting as (
  select invoice_id from entries group by invoice_id, gross_cents
  having coalesce(sum(commission_cents) filter (where early), 0) = gross_cents
)
update marketplace_entries e set commission_invoice_id = x.invoice_id
  from entries x
  where x.entry_id = e.id and x.open and (x.early or x.invoice_id not in (select invoice_id from fitting));
insert into platform_settings (key, value, updated_by)
  values ('commissionCorrectionsFrom', to_jsonb(now()), null)
  on conflict (key) do nothing;
