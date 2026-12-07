create table platform_announcements (
  id          uuid primary key default gen_random_uuid(),
  subject     bytea not null,
  audience    text not null check (audience in ('everyone', 'org_admins', 'organisation', 'platform_accounts')),
  tenant_id   uuid references tenants (id) on delete set null,
  sent_by     uuid references accounts (id) on delete set null,
  recipients  int not null default 0,
  created_at  timestamptz not null default now()
);
create index platform_announcements_recent_idx on platform_announcements (created_at desc);

alter table platform_conversations add column announcement_id uuid references platform_announcements (id) on delete cascade;
create index platform_conversations_announcement_idx on platform_conversations (announcement_id);
