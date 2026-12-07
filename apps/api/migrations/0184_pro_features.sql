
create table pro_goals (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts (id) on delete cascade,
  title text not null check (length(title) between 1 and 200),
  due date,
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create index pro_goals_account_idx on pro_goals (account_id, created_at);
create table pro_study_blocks (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts (id) on delete cascade,
  weekday integer not null check (weekday between 1 and 7),
  start_minute integer not null check (start_minute between 0 and 1439),
  minutes integer not null check (minutes between 5 and 600),
  title text not null check (length(title) between 1 and 200),
  created_at timestamptz not null default now()
);
create index pro_study_blocks_account_idx on pro_study_blocks (account_id, weekday, start_minute);
create table pro_documents (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts (id) on delete cascade,
  title text not null check (length(title) between 1 and 200),
  filename text not null,
  bytes integer not null,
  passages integer not null default 0,
  created_at timestamptz not null default now()
);
create index pro_documents_account_idx on pro_documents (account_id, created_at desc);
create table pro_document_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references pro_documents (id) on delete cascade,
  account_id uuid not null references accounts (id) on delete cascade,
  heading text not null default '',
  text text not null,
  tsv tsvector generated always as (to_tsvector('simple', heading || ' ' || text)) stored
);
create index pro_document_chunks_tsv_idx on pro_document_chunks using gin (tsv);
create index pro_document_chunks_account_idx on pro_document_chunks (account_id);
create table pro_decks (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts (id) on delete cascade,
  title text not null check (length(title) between 1 and 200),
  created_at timestamptz not null default now()
);
create table pro_cards (
  id uuid primary key default gen_random_uuid(),
  deck_id uuid not null references pro_decks (id) on delete cascade,
  account_id uuid not null references accounts (id) on delete cascade,
  front text not null check (length(front) between 1 and 2000),
  back text not null check (length(back) between 1 and 4000),
  ease real not null default 2.5,
  interval_days integer not null default 0,
  repetitions integer not null default 0,
  due_at timestamptz not null default now(),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index pro_cards_due_idx on pro_cards (account_id, due_at);
create index pro_cards_deck_idx on pro_cards (deck_id);
create table pro_reviews (
  id bigint generated always as identity primary key,
  account_id uuid not null references accounts (id) on delete cascade,
  card_id uuid references pro_cards (id) on delete set null,
  grade integer not null check (grade between 0 and 5),
  reviewed_at timestamptz not null default now()
);
create index pro_reviews_account_idx on pro_reviews (account_id, reviewed_at);
create table pro_report_settings (
  account_id uuid primary key references accounts (id) on delete cascade,
  monthly_email boolean not null default false,
  last_sent_month date
);
