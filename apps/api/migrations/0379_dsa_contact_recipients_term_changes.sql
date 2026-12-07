alter table platform_operator
  add column dsa_contact_email text check (length(dsa_contact_email) <= 200 and dsa_contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');
create table dsa_active_recipients (
  month      date not null check (month = date_trunc('month', month)::date),
  recipient  uuid not null,
  country    text check (country ~ '^[A-Z]{2}$'),
  excluded   boolean not null default false,
  primary key (month, recipient)
);
revoke all on dsa_active_recipients from academy_app;

create table dsa_recipient_months (
  month         date primary key check (month = date_trunc('month', month)::date),
  recipients    int not null check (recipients >= 0),
  outside_eu    int not null check (outside_eu >= 0),
  unknown       int not null check (unknown >= 0),
  excluded      int not null check (excluded >= 0),
  computed_at   timestamptz not null default now(),
  check (outside_eu + unknown <= recipients)
);
revoke all on dsa_recipient_months from academy_app;
create table marketplace_term_changes (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid references tenants (id) on delete cascade,
  terms          jsonb not null check (jsonb_typeof(terms) = 'object' and terms <> '{}'::jsonb
                   and (terms - array['saleModel', 'commissionBps', 'commissionFixedCents', 'providerFeesBy', 'holdDays',
                                      'payoutInterval', 'refundCommission', 'disputeCostsBy']) = '{}'::jsonb),
  previous       jsonb not null default '{}'::jsonb check (jsonb_typeof(previous) = 'object'),
  note           text check (length(note) <= 500),
  requested_by   text not null check (length(requested_by) between 3 and 254),
  requested_at   timestamptz not null default now(),
  notified_at    timestamptz,
  notified       int check (notified >= 0),
  effective_at   timestamptz,
  applied_at     timestamptz,
  cancelled_at   timestamptz,
  cancelled_by   text check (length(cancelled_by) between 3 and 254),
  withdrawal_notified_at timestamptz,
  check ((notified_at is null) = (effective_at is null)),
  check (effective_at is null or effective_at >= notified_at + interval '15 days'),
  check (applied_at is null or (effective_at is not null and applied_at >= effective_at)),
  check (applied_at is null or cancelled_at is null),
  check (tenant_id is null or (terms - array['saleModel', 'commissionBps', 'commissionFixedCents']) = '{}'::jsonb)
);
create unique index marketplace_term_changes_open on marketplace_term_changes (coalesce(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where applied_at is null and cancelled_at is null;
create index marketplace_term_changes_due on marketplace_term_changes (effective_at) where applied_at is null and cancelled_at is null;
revoke all on marketplace_term_changes from academy_app;
