-- deploy: expand
create table lab_model_charges (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references lab_projects (id) on delete cascade,
  session_id uuid references lab_sessions (id) on delete set null,
  user_id uuid references users (id) on delete set null,
  account_id uuid references accounts (id) on delete set null,
  reserved_eur numeric(12,6) not null check (reserved_eur > 0),
  actual_eur numeric(12,6) check (actual_eur >= 0),
  created_at timestamptz not null default now()
);
create index lab_model_charge_session_idx on lab_model_charges(session_id);
create index lab_model_charge_user_day_idx on lab_model_charges(user_id, created_at) where user_id is not null;
create index lab_model_charge_account_day_idx on lab_model_charges(account_id, created_at) where account_id is not null;
alter table lab_model_charges enable row level security;
alter table lab_model_calls add column budget_charge_id uuid references lab_model_charges(id);
create unique index lab_model_one_log_per_charge on lab_model_calls(budget_charge_id) where budget_charge_id is not null;
