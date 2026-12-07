
create table question_banks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id) on delete cascade,
  title text not null check (length(title) between 1 and 200),
  created_by uuid references users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index question_banks_tenant_idx on question_banks (tenant_id);

create table bank_questions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id) on delete cascade,
  bank_id uuid not null references question_banks (id) on delete cascade,
  position integer not null,
  question jsonb not null,
  unique (bank_id, position)
);
create table quiz_sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id) on delete cascade,
  user_id uuid not null references users (id) on delete cascade,
  learning_object_id uuid not null references learning_objects (id) on delete cascade,
  started_at timestamptz not null default now(),
  deadline_at timestamptz,
  questions jsonb not null,
  submitted_at timestamptz,
  attempt_id uuid references quiz_attempts (id) on delete set null
);
create index quiz_sessions_open_idx on quiz_sessions (user_id, learning_object_id) where submitted_at is null;

do $$
declare t text;
begin
  foreach t in array array['question_banks', 'bank_questions', 'quiz_sessions'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
