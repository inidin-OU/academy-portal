create table course_offers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  snapshot jsonb not null,
  status text not null default 'draft' check (status in ('draft','published','archived')),
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (tenant_id,id)
);
create table course_offer_courses (
  tenant_id uuid not null references tenants(id) on delete cascade,
  offer_id uuid not null,
  course_id uuid not null references courses(id) deferrable initially deferred,
  primary key (offer_id,course_id),
  foreign key (tenant_id,offer_id) references course_offers(tenant_id,id) on delete cascade
);
create table course_offer_purchases (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  offer_id uuid not null,
  user_id uuid references users(id) on delete set null,
  stripe_account text not null,
  stripe_live boolean not null,
  checkout_id text,
  checkout_url text,
  checkout_request jsonb not null default '{}',
  subscription_id text,
  customer_id text,
  status text not null default 'pending' check (status in ('pending','active','expired','cancelled','refunded','failed')),
  subscription_status text,
  access_until timestamptz,
  cancel_at_period_end boolean not null default false,
  cancel_requested boolean not null default false,
  synced_at timestamptz not null default now(),
  sync_error boolean not null default false,
  created_at timestamptz not null default now(),
  unique (tenant_id,id),
  unique (tenant_id,checkout_id),
  unique (tenant_id,subscription_id),
  foreign key (tenant_id,offer_id) references course_offers(tenant_id,id) deferrable initially deferred
);
create unique index course_offer_one_pending_purchase on course_offer_purchases(tenant_id,offer_id,user_id)
  where status = 'pending' and user_id is not null;
create index course_offer_sync on course_offer_purchases(synced_at) where status in ('pending','active') or cancel_requested;
create table course_offer_payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  purchase_id uuid not null,
  provider_id text not null,
  payment_intent_id text,
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null,
  period_start timestamptz,
  period_end timestamptz,
  paid_at timestamptz not null,
  refunded boolean not null default false,
  document_url text,
  unique (purchase_id,provider_id),
  foreign key (tenant_id,purchase_id) references course_offer_purchases(tenant_id,id) on delete cascade
);
create index course_offer_payment_intent on course_offer_payments(tenant_id,payment_intent_id);
do $$ declare t text; begin
  foreach t in array array['course_offers','course_offer_courses','course_offer_purchases','course_offer_payments'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant on %I using (tenant_id = current_setting(''app.tenant_id'',true)::uuid) with check (tenant_id = current_setting(''app.tenant_id'',true)::uuid)',t);
    execute format('grant select,insert,update,delete on %I to academy_app',t);
  end loop;
end $$;
create function course_offer_access(p_course uuid,p_user uuid) returns boolean language sql stable as $$
  select exists (
    select 1 from course_offer_purchases p join course_offer_courses c on c.offer_id = p.offer_id
      join course_offers o on o.id = p.offer_id
    where c.course_id = p_course and p.user_id = p_user and p.status = 'active'
      and (o.snapshot->>'interval' = 'once' or exists (
        select 1 from course_offer_payments x where x.purchase_id = p.id and not x.refunded
          and x.period_start <= now() and x.period_end > now()
      ))
  )
$$;
grant execute on function course_offer_access(uuid,uuid) to academy_app;
create or replace function course_access(p_course uuid,p_user uuid) returns boolean language sql stable as $$
  select exists (
    select 1 from courses c where c.id = p_course and c.status = 'published' and (
      (c.access = 'organisation' and c.price_cents is null and exists (select 1 from users u where u.id = p_user and not u.external))
      or exists (select 1 from course_enrollments e where e.course_id = c.id and e.user_id = p_user and e.status = 'active')
      or exists (select 1 from course_class_assignments a join class_members m on m.class_id = a.class_id where a.course_id = c.id and m.user_id = p_user)
      or exists (select 1 from training_requirements r join team_members m on m.team_id = r.team_id where r.course_id = c.id and r.archived_at is null and m.user_id = p_user)
      or (c.kind = 'course' and program_course_open(c.id,p_user))
      or course_offer_access(c.id,p_user)
    )
  ) and course_knowledge_ok(p_course,p_user)
$$;
