
create table personal_academies (
  cell_id    text primary key,
  tenant_id  uuid not null unique references tenants (id) on delete cascade,
  author_id  uuid not null references users (id),
  created_at timestamptz not null default now()
);

create table course_claims (
  tenant_id           uuid not null references tenants (id) on delete cascade,
  course_id           uuid not null references courses (id) on delete cascade,
  learning_object_id  uuid not null references learning_objects (id) on delete cascade,
  claim_id            uuid not null references commons_claims (id) on delete cascade,
  number              integer not null,
  primary key (learning_object_id, claim_id)
);
create index course_claims_claim_idx on course_claims (claim_id);
create index course_claims_course_idx on course_claims (course_id);
alter table course_claims enable row level security;
create policy tenant_isolation on course_claims
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select on course_claims to academy_app;
alter table generation_runs add column course_id uuid references courses (id) on delete set null;
