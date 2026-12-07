
alter table support_tickets
  add column first_response_at timestamptz,
  add column resolved_at       timestamptz,
  add column rating            smallint check (rating between 1 and 5),
  add column rating_comment    text,
  add column rated_at          timestamptz,
  add column merged_into       uuid references support_tickets (id) on delete set null;

update support_tickets t set first_response_at = (
  select min(m.created_at) from support_ticket_messages m where m.ticket_id = t.id and m.side <> 'reporter' and not m.internal
);
update support_tickets set resolved_at = updated_at where status in ('resolved', 'closed');

alter table support_ticket_events drop constraint support_ticket_events_kind_check;
alter table support_ticket_events add constraint support_ticket_events_kind_check
  check (kind in ('opened', 'status', 'priority', 'assigned', 'escalated', 'merged', 'rated'));
create table support_canned_replies (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid references tenants (id) on delete cascade,
  title       text not null,
  body        text not null,
  created_by  uuid references accounts (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index support_canned_replies_tenant_idx on support_canned_replies (tenant_id, title);
