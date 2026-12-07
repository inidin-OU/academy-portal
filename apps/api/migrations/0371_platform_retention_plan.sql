create table platform_retention_plan (
  kind           text primary key check (kind in ('inactive_accounts', 'accounting_records', 'server_logs', 'ai_usage',
                   'companion_conversations', 'support_tickets', 'declarations', 'backups', 'account_erasure')),
  position       int not null unique,
  period_hours   int check (period_hours > 0),
  period_days    int check (period_days > 0),
  period_months  int check (period_months > 0),
  counted_from   text check (counted_from in ('last_sign_in', 'financial_year_end', 'created', 'closed', 'received', 'request')),
  notice_days    int check (notice_days > 0),
  action         text not null check (action in ('erase', 'delete', 'lock_then_delete', 'with_account', 'overwrite')),
  done_by        text not null check (done_by in ('sweep', 'server', 'backups', 'erasure', 'person')),
  basis          text not null check (length(basis) between 3 and 500),
  check (num_nonnulls(period_hours, period_days, period_months) <= 1),
  check (kind <> 'accounting_records' or period_months >= 84)
);

insert into platform_retention_plan (kind, position, period_hours, period_days, period_months, counted_from, notice_days, action, done_by, basis) values
  ('inactive_accounts', 1, null, null, 24, 'last_sign_in', 30, 'erase', 'sweep',
    'Storage limitation (Art. 5(1)(e) GDPR): a free account nobody signed in to for 24 months is erased like a deletion by the person, after an email 30 days before. Signing in starts the period again. Organisations'' accounts are theirs.'),
  ('accounting_records', 2, null, null, 84, 'financial_year_end', null, 'lock_then_delete', 'sweep',
    'applicable accounting requirements § 12: source documents seven years from the end of the financial year (Art. 17(3)(b) GDPR). Records of erased people and organisations are moved to the locked accounting archive, readable only for accounting; then deleted.'),
  ('server_logs', 3, null, 30, null, 'created', null, 'delete', 'server',
    'Server and access logs (journald, nginx) for security and fault finding (Art. 6(1)(f), Art. 32 GDPR); rotated by the server.'),
  ('ai_usage', 4, null, null, 13, 'created', null, 'delete', 'sweep',
    'Records of AI calls the platform served (provider, model, tokens, cost; no content), for costs and limits a year back.'),
  ('companion_conversations', 5, null, null, null, null, null, 'with_account', 'person',
    'Kept in the person''s encrypted vault until they delete them, at most until the account is erased (ADR 0138).'),
  ('support_tickets', 6, null, null, 36, 'closed', null, 'delete', 'sweep',
    'Three years after closing, the limitation period for claims (General Part of the Civil Code Act § 146); with their attachments. The platform''s queue; an organisation''s queue is the organisation''s.'),
  ('declarations', 7, null, null, 36, 'received', null, 'delete', 'sweep',
    'Declarations to cancel or withdraw: three years, the limitation period for claims (General Part of the Civil Code Act § 146).'),
  ('backups', 8, null, null, 12, 'created', null, 'overwrite', 'backups',
    'Backups only to recover from a fault, at most 12 months; erasures are run again after a restore (ADR 0316).'),
  ('account_erasure', 9, 48, null, null, 'request', null, 'erase', 'erasure',
    'An account is erased at once when the person deletes it, at the latest within 48 hours, and finally: accounts never go to a trash.');
create table platform_retention_runs (
  id           uuid primary key default gen_random_uuid(),
  day          date unique,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  counts       jsonb not null default '{}'::jsonb check (jsonb_typeof(counts) = 'object'),
  forecast     jsonb not null default '{}'::jsonb check (jsonb_typeof(forecast) = 'object'),
  failed       text[] not null default '{}'
);
create index platform_retention_runs_started_idx on platform_retention_runs (started_at desc);
create table account_inactivity_notices (
  account_id   uuid primary key references accounts (id) on delete cascade,
  notified_at  timestamptz not null default now(),
  erase_after  timestamptz not null,
  check (erase_after > notified_at)
);
create table accounting_archive (
  id           uuid primary key default gen_random_uuid(),
  source       text not null check (source in ('marketplace_invoices', 'marketplace_commission_invoices', 'marketplace_payouts',
                 'marketplace_entries', 'orders', 'course_offer_payments', 'course_orders', 'point_pack_orders')),
  source_id    text not null,
  tenant_id    uuid,
  account_id   uuid,
  organisation jsonb check (organisation is null or jsonb_typeof(organisation) = 'object'),
  record       jsonb not null check (jsonb_typeof(record) = 'object'),
  occurred_at  timestamptz not null,
  reason       text not null check (reason in ('organisation_erased', 'account_erased')),
  archived_at  timestamptz not null default now(),
  unique (source, source_id)
);
create index accounting_archive_occurred_idx on accounting_archive (occurred_at);
create index accounting_archive_tenant_idx on accounting_archive (tenant_id) where tenant_id is not null;
revoke all on platform_retention_plan, platform_retention_runs, account_inactivity_notices, accounting_archive from academy_app;
grant insert on accounting_archive to academy_app;
create index ai_usage_created_idx on ai_usage (created_at);
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select on platform_retention_plan, platform_retention_runs, account_inactivity_notices, accounting_archive to academy_admin_core;
  end if;
end $$;
