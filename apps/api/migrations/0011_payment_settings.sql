create table payment_settings (
  tenant_id            uuid primary key references tenants (id) on delete cascade,
  provider             text not null default 'stripe' check (provider in ('stripe')),
  secret_key           text not null,
  webhook_secret       text not null,
  key_hint             text not null,
  account_id           text,
  account_name         text,
  livemode             boolean not null default false,
  automatic_tax        boolean not null default false,
  invoices             boolean not null default false,
  updated_by           uuid references users (id) on delete set null,
  updated_at           timestamptz not null default now()
);
alter table payment_settings enable row level security;
create policy tenant_isolation on payment_settings
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on payment_settings to academy_app;
create or replace function course_access(p_course uuid, p_user uuid) returns boolean
language sql stable as $$
  select exists (
    select 1 from courses c
    where c.id = p_course and c.status = 'published' and (
      (c.access = 'organisation' and c.price_cents is null and exists (select 1 from users u where u.id = p_user and not u.external))
      or exists (select 1 from course_enrollments e where e.course_id = c.id and e.user_id = p_user and e.status = 'active')
      or exists (
        select 1 from course_class_assignments a join class_members m on m.class_id = a.class_id
        where a.course_id = c.id and m.user_id = p_user
      )
    )
  )
$$;
