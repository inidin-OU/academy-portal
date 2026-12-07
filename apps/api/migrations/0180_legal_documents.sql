create table legal_documents (
  key text primary key check (key in ('terms', 'sales', 'privacy', 'withdrawal', 'cookies', 'acceptableUse', 'disclaimer')),
  termly_id uuid not null,
  updated_by uuid references accounts (id) on delete set null,
  updated_at timestamptz not null default now()
);
