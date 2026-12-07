-- deploy: expand (ADR 0552)
drop index if exists marketplace_commission_invoices_month;
create unique index if not exists marketplace_commission_invoices_month_rate
  on marketplace_commission_invoices (tenant_id, month, rate_bps) where corrects_id is null;
create table if not exists marketplace_commission_credit_refs (
  credit_id  uuid not null references marketplace_commission_invoices (id) on delete cascade,
  invoice_id uuid not null references marketplace_commission_invoices (id) on delete cascade,
  primary key (credit_id, invoice_id)
);
create index if not exists marketplace_commission_credit_refs_invoice on marketplace_commission_credit_refs (invoice_id);
revoke all on marketplace_commission_credit_refs from academy_app;
comment on table marketplace_commission_credit_refs is
  'The commission invoices a credit note corrects, as printed on it (ADR 0552 addendum, 03.12.2026).';
