create table trash_items (
  id                  uuid primary key default gen_random_uuid(),
  kind                text not null check (kind in ('presentation', 'video', 'whiteboard', 'diagram', 'question_bank', 'slide_design',
                        'note', 'pro_document', 'pro_deck', 'community_post')),
  item_id             uuid not null,
  tenant_id           uuid references tenants (id) on delete cascade,
  account_id          uuid references accounts (id) on delete cascade,
  scope               text not null check (scope in ('organisation', 'personal')),
  title               text not null default '' check (length(title) <= 300),
  owner_user_id       uuid references users (id) on delete set null,
  deleted_by          uuid references users (id) on delete set null,
  deleted_by_account  uuid references accounts (id) on delete set null,
  deleted_at          timestamptz not null default now(),
  purge_after         timestamptz not null,
  unique (kind, item_id),
  check (tenant_id is not null or account_id is not null),
  check (scope = 'personal' or tenant_id is not null)
);
create index trash_items_tenant_idx on trash_items (tenant_id, deleted_at desc);
create index trash_items_account_idx on trash_items (account_id, deleted_at desc);
create index trash_items_due_idx on trash_items (purge_after);
alter table trash_items enable row level security;
create policy tenant_isolation on trash_items
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on trash_items to academy_app;
do $$
declare t text;
begin
  foreach t in array array['presentations', 'video_assets', 'whiteboards', 'diagrams', 'question_banks', 'slide_designs', 'learner_notes'] loop
    execute format('alter table %I add column trashed_at timestamptz', t);
    execute format(
      'create policy trash_hidden on %I as restrictive
         using (trashed_at is null or current_setting(''app.trash'', true) = ''on'')
         with check (trashed_at is null or current_setting(''app.trash'', true) = ''on'')',
      t);
  end loop;
end $$;
alter table pro_documents add column trashed_at timestamptz;
alter table pro_decks add column trashed_at timestamptz;
