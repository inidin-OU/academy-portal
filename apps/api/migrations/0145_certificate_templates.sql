create table certificate_templates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id) on delete cascade,
  course_id uuid references courses (id) on delete cascade,
  title text not null default '' check (length(title) <= 120),
  body text not null default '' check (length(body) <= 4000),
  signer_name text not null default '' check (length(signer_name) <= 120),
  signer_role text not null default '' check (length(signer_role) <= 120),
  accent text not null default '#4f46e5' check (accent ~ '^#[0-9a-fA-F]{6}$'),
  orientation text not null default 'landscape' check (orientation in ('landscape', 'portrait')),
  updated_by uuid references users (id) on delete set null,
  updated_at timestamptz not null default now()
);
create unique index certificate_templates_default on certificate_templates (tenant_id) where course_id is null;
create unique index certificate_templates_course on certificate_templates (course_id) where course_id is not null;
alter table certificate_templates enable row level security;
create policy tenant_isolation on certificate_templates
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on certificate_templates to academy_app;
alter table training_records add column certificate_mailed_at timestamptz;
update training_records set certificate_mailed_at = coalesce(completed_at, now()) where status = 'completed';
create index training_records_certificate_mail on training_records (completed_at) where status = 'completed' and certificate_mailed_at is null;
