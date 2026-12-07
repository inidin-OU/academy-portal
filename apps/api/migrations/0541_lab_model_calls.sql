-- deploy: expand (ADR 0550)
create table lab_model_calls (
  id             bigint generated always as identity primary key,
  tenant_id      uuid references tenants (id) on delete cascade,
  project_id     uuid not null references lab_projects (id) on delete cascade,
  session_id     uuid references lab_sessions (id) on delete set null,
  user_id        uuid references users (id) on delete set null,
  account_id     uuid references accounts (id) on delete set null,
  role           text not null check (role in ('standard', 'fast', 'reasoning')),
  model          text not null check (length(model) <= 200),
  stream         boolean not null default false,
  status         text not null check (status in ('ok', 'error')),
  error_code     text check (length(error_code) <= 80),
  input_tokens   int not null default 0,
  output_tokens  int not null default 0,
  tool_calls     int not null default 0,
  cost_eur       numeric(12, 6) not null default 0,
  cost_estimated boolean not null default false,
  latency_ms     int not null default 0,
  sealed         jsonb not null,
  created_at     timestamptz not null default now()
);
create index lab_model_calls_project_idx on lab_model_calls (project_id, id desc);
create index lab_model_calls_session_idx on lab_model_calls (session_id) where session_id is not null;
create index lab_model_calls_user_day_idx on lab_model_calls (user_id, created_at) where user_id is not null;
create index lab_model_calls_account_day_idx on lab_model_calls (account_id, created_at) where account_id is not null;

alter table lab_model_calls enable row level security;
create policy tenant_isolation on lab_model_calls
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, delete on lab_model_calls to academy_app;
alter table classes
  add column lab_ai_session_eur numeric(6, 2) check (lab_ai_session_eur > 0 and lab_ai_session_eur <= 1000),
  add column lab_ai_day_eur numeric(6, 2) check (lab_ai_day_eur > 0 and lab_ai_day_eur <= 1000);
