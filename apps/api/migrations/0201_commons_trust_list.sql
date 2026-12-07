
create table commons_trust_list (
  host        text primary key check (host ~ '^\.?[a-z0-9-]+(\.[a-z0-9-]+)+$'),
  trust       text not null check (trust in ('official', 'expert', 'general', 'low')),
  license     text check (license in ('public_domain', 'official_work', 'cc0', 'cc_by', 'cc_by_sa', 'open_docs', 'copyrighted')),
  group_name  text check (group_name is null or length(group_name) between 1 and 200),
  note        text check (note is null or length(note) <= 500),
  created_by  uuid,
  created_at  timestamptz not null default now()
);
