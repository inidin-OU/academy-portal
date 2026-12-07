create table contract_text_snapshots (
  hash        text primary key check (hash ~ '^[0-9a-f]{64}$'),
  html        text not null check (length(html) between 1 and 2000000),
  created_at  timestamptz not null default now()
);

create table contract_acceptances (
  id                uuid primary key default gen_random_uuid(),
  account_id        uuid references accounts (id) on delete set null,
  kind              text not null check (kind in ('premium', 'course_order', 'order', 'course_offer_purchase')),
  ref_id            uuid not null,
  seller_tenant_id  uuid references tenants (id) on delete set null,
  seller_name       text check (length(seller_name) <= 200),
  title             text not null default '' check (length(title) <= 300),
  accepted_at       timestamptz not null default now(),
  unique (kind, ref_id)
);
create index contract_acceptances_account_idx on contract_acceptances (account_id, accepted_at desc);

create table contract_acceptance_documents (
  acceptance_id   uuid not null references contract_acceptances (id) on delete cascade,
  doc             text not null check (doc in ('terms', 'sales', 'withdrawal')),
  party           text not null check (party in ('platform', 'organisation')),
  source          text not null check (source in ('termly_text', 'own_text', 'link', 'termly_policy')),
  text_id         bigint references legal_document_texts (id),
  snapshot_hash   text references contract_text_snapshots (hash),
  content_hash    text check (content_hash ~ '^[0-9a-f]{64}$'),
  termly_id       uuid,
  url             text check (length(url) <= 2000),
  language        text check (language ~ '^[a-z]{2}(-[a-z]{2})?$'),
  version_at      timestamptz,
  primary key (acceptance_id, doc),
  check (source <> 'termly_text' or (text_id is not null and content_hash is not null)),
  check (source <> 'own_text' or (snapshot_hash is not null and content_hash = snapshot_hash)),
  check (source not in ('link', 'termly_policy') or url is not null)
);
