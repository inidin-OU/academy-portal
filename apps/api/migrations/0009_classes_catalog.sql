alter table courses
  add column access text not null default 'organisation' check (access in ('organisation', 'restricted')),
  add column listed_publicly boolean not null default false,
  add column price_cents integer check (price_cents is null or price_cents >= 50),
  add column currency text not null default 'eur' check (currency ~ '^[a-z]{3}$');
alter table users add column external boolean not null default false;
create table classes (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  name        text not null,
  description text not null default '',
  created_by  uuid references users (id) on delete set null,
  created_at  timestamptz not null default now(),
  archived_at timestamptz,
  unique (tenant_id, name)
);

create table class_members (
  tenant_id   uuid not null references tenants (id) on delete cascade,
  class_id    uuid not null references classes (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  role        text not null default 'learner' check (role in ('learner', 'teacher')),
  added_at    timestamptz not null default now(),
  primary key (class_id, user_id)
);
create index class_members_user_idx on class_members (user_id);
create table course_class_assignments (
  tenant_id   uuid not null references tenants (id) on delete cascade,
  course_id   uuid not null references courses (id) on delete cascade,
  class_id    uuid not null references classes (id) on delete cascade,
  due_at      timestamptz,
  assigned_by uuid references users (id) on delete set null,
  assigned_at timestamptz not null default now(),
  primary key (course_id, class_id)
);
create index course_class_assignments_class_idx on course_class_assignments (class_id);
create table course_enrollments (
  tenant_id   uuid not null references tenants (id) on delete cascade,
  course_id   uuid not null references courses (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  source      text not null check (source in ('assigned', 'registration', 'purchase')),
  status      text not null default 'active' check (status in ('active', 'revoked')),
  due_at      timestamptz,
  created_at  timestamptz not null default now(),
  primary key (course_id, user_id)
);
create index course_enrollments_user_idx on course_enrollments (user_id);
create table orders (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references tenants (id) on delete cascade,
  course_id             uuid not null references courses (id) on delete restrict,
  user_id               uuid references users (id) on delete set null,
  amount_cents          integer not null,
  currency              text not null,
  status                text not null default 'pending' check (status in ('pending', 'paid', 'expired', 'refunded', 'failed')),
  provider              text not null default 'stripe',
  checkout_session_id   text unique,
  payment_intent_id     text,
  customer_email        text,
  created_at            timestamptz not null default now(),
  paid_at               timestamptz,
  refunded_at           timestamptz
);
create index orders_tenant_idx on orders (tenant_id, created_at desc);
create index orders_payment_intent_idx on orders (payment_intent_id);

do $$
declare t text;
begin
  foreach t in array array['classes', 'class_members', 'course_class_assignments', 'course_enrollments', 'orders'] loop
    execute format('alter table %I enable row level security', t);
    execute format($p$create policy tenant_isolation on %I
      using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
create function course_access(p_course uuid, p_user uuid) returns boolean
language sql stable as $$
  select exists (
    select 1 from courses c
    where c.id = p_course and c.status = 'published' and (
      (c.access = 'organisation' and exists (select 1 from users u where u.id = p_user and not u.external))
      or exists (select 1 from course_enrollments e where e.course_id = c.id and e.user_id = p_user and e.status = 'active')
      or exists (
        select 1 from course_class_assignments a join class_members m on m.class_id = a.class_id
        where a.course_id = c.id and m.user_id = p_user
      )
    )
  )
$$;
grant execute on function course_access(uuid, uuid) to academy_app;
