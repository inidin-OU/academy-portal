-- deploy: expand (ADR 0535)
alter table marketplace_invoices add column if not exists time_zone text not null default 'UTC';
alter table marketplace_invoices alter column time_zone set default 'UTC';
alter table marketplace_commission_invoices add column if not exists time_zone text not null default 'UTC';
alter table marketplace_commission_invoices alter column time_zone set default 'UTC';
alter table marketplace_payout_runs add column if not exists time_zone text not null default 'UTC';
alter table marketplace_payout_runs alter column time_zone set default 'UTC';
alter table marketplace_commission_invoices add column if not exists period_start timestamptz;
alter table marketplace_commission_invoices add column if not exists period_end timestamptz;
update marketplace_commission_invoices
  set period_start = month::timestamptz, period_end = (month + interval '1 month')::timestamptz
  where period_start is null or period_end is null;
create or replace function keep_commission_period() returns trigger
language plpgsql as $$
begin
  if new.period_start is null then new.period_start := new.month::timestamptz; end if;
  if new.period_end is null then new.period_end := (new.month + interval '1 month')::timestamptz; end if;
  return new;
end
$$;
drop trigger if exists marketplace_commission_invoices_period on marketplace_commission_invoices;
create trigger marketplace_commission_invoices_period before insert on marketplace_commission_invoices
  for each row execute function keep_commission_period();
alter table marketplace_commission_invoices alter column period_start set not null;
alter table marketplace_commission_invoices alter column period_end set not null;
alter table marketplace_commission_invoices
  add constraint marketplace_commission_invoices_period check (period_start < period_end);
