create table content_notices (
  id                  uuid primary key default gen_random_uuid(),
  ref                 bigint generated always as identity unique,
  source              text not null check (source in ('portal', 'email')),
  reporter_account_id uuid references accounts (id) on delete set null,
  reporter_name       text not null default '' check (length(reporter_name) <= 200),
  reporter_email      text check (reporter_email is null or (reporter_email = lower(reporter_email) and length(reporter_email) <= 320)),
  reporter_locale     text,
  item_kind           text not null check (item_kind in ('course', 'lesson', 'course_file', 'video', 'presentation', 'creative_artifact',
                        'mentoring_file', 'trainer_profile', 'mentor_profile', 'message', 'organisation', 'community_post', 'other')),
  item_id             uuid,
  item_label          text not null default '' check (length(item_label) <= 300),
  item_link           text check (item_link is null or length(item_link) <= 2000),
  item_excerpt        text check (item_excerpt is null or length(item_excerpt) <= 4000),
  tenant_id           uuid references tenants (id) on delete set null,
  affected_account_id uuid references accounts (id) on delete set null,
  affected_user_id    uuid references users (id) on delete set null,
  ground              text not null check (ground in ('illegal', 'terms')),
  category            text not null check (category in ('illegal_hate_violence', 'illegal_intellectual_property', 'illegal_privacy',
                        'illegal_child_safety', 'illegal_scam_fraud', 'illegal_terrorism', 'illegal_non_consensual_image', 'illegal_other',
                        'terms_harassment', 'terms_spam', 'terms_inappropriate', 'terms_misleading', 'terms_other')),
  explanation         text not null check (length(explanation) between 10 and 5000),
  good_faith          boolean not null check (good_faith),
  received_at         timestamptz not null default now(),
  handler             text not null check (handler in ('organisation', 'platform')),
  escalated_at        timestamptz,
  receipt_sent_at     timestamptz,
  status              text not null default 'open' check (status in ('open', 'decided')),
  decided_at          timestamptz,
  decision            text check (decision in ('removed', 'restricted', 'account_restricted', 'account_suspended', 'no_action')),
  reporter_told_at    timestamptz,
  mail_attempts       int not null default 0,
  entered_by          text check (entered_by is null or length(entered_by) <= 320),
  created_at          timestamptz not null default now(),
  check ((status = 'open') = (decided_at is null))
);
create index content_notices_open_idx on content_notices (handler, received_at) where status = 'open';
create index content_notices_tenant_idx on content_notices (tenant_id, received_at desc);
create index content_notices_reporter_idx on content_notices (reporter_account_id, received_at desc);
create index content_notices_item_idx on content_notices (item_kind, item_id);
create index content_notices_mail_idx on content_notices (received_at) where receipt_sent_at is null or (status = 'decided' and reporter_told_at is null);
create table content_notice_decisions (
  id               uuid primary key default gen_random_uuid(),
  notice_id        uuid not null references content_notices (id) on delete cascade,
  decided_by       text not null check (decided_by in ('organisation', 'platform')),
  actor_user_id    uuid references users (id) on delete set null,
  actor_account_id uuid references accounts (id) on delete set null,
  operator         text check (operator is null or length(operator) <= 320),
  decision         text not null check (decision in ('removed', 'restricted', 'account_restricted', 'account_suspended', 'no_action')),
  facts            text not null check (length(facts) between 10 and 3000),
  ground           text check (ground in ('law', 'terms')),
  rule             text not null default '' check (length(rule) <= 500),
  automated        boolean not null default false,
  statement_id     uuid,
  created_at       timestamptz not null default now()
);
create index content_notice_decisions_notice_idx on content_notice_decisions (notice_id, created_at);
create table statements_of_reasons (
  id                  uuid primary key default gen_random_uuid(),
  ref                 bigint generated always as identity unique,
  account_id          uuid references accounts (id) on delete set null,
  user_id             uuid references users (id) on delete set null,
  tenant_id           uuid references tenants (id) on delete set null,
  decided_by          text not null check (decided_by in ('organisation', 'platform')),
  actor_user_id       uuid references users (id) on delete set null,
  actor_account_id    uuid references accounts (id) on delete set null,
  operator            text check (operator is null or length(operator) <= 320),
  action              text not null check (action in ('content_removed', 'content_hidden', 'visibility_restricted', 'muted',
                        'account_restricted', 'account_suspended', 'seller_restricted', 'video_hidden')),
  item_kind           text,
  item_id             uuid,
  item_label          text not null default '' check (length(item_label) <= 300),
  facts               text not null check (length(facts) between 1 and 3000),
  ground              text not null check (ground in ('law', 'terms')),
  rule                text not null default '' check (length(rule) <= 500),
  until               timestamptz,
  notice_id           uuid references content_notices (id) on delete set null,
  automated_detection boolean not null default false,
  automated_decision  boolean not null default false,
  created_at          timestamptz not null default now(),
  sent_at             timestamptz,
  send_attempts       int not null default 0,
  undeliverable       boolean not null default false
);
create index statements_of_reasons_account_idx on statements_of_reasons (account_id, created_at desc);
create index statements_of_reasons_tenant_idx on statements_of_reasons (tenant_id, created_at desc);
create index statements_of_reasons_unsent_idx on statements_of_reasons (created_at) where sent_at is null and not undeliverable;
alter table content_notice_decisions add constraint content_notice_decisions_statement_fk foreign key (statement_id) references statements_of_reasons (id) on delete set null;
alter table statements_of_reasons enable row level security;
create policy tenant_isolation on statements_of_reasons
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert on statements_of_reasons to academy_app;
create table account_moderation (
  id           uuid primary key default gen_random_uuid(),
  account_id   uuid not null references accounts (id) on delete cascade,
  kind         text not null check (kind in ('restricted', 'suspended')),
  facts        text not null check (length(facts) between 10 and 3000),
  ground       text not null check (ground in ('law', 'terms')),
  rule         text not null default '' check (length(rule) <= 500),
  until        timestamptz,
  notice_id    uuid references content_notices (id) on delete set null,
  statement_id uuid references statements_of_reasons (id) on delete set null,
  operator     text not null check (length(operator) <= 320),
  created_at   timestamptz not null default now(),
  lifted_at    timestamptz,
  lifted_by    text check (lifted_by is null or length(lifted_by) <= 320),
  lift_note    text check (lift_note is null or length(lift_note) <= 2000)
);
create unique index account_moderation_in_force_idx on account_moderation (account_id) where lifted_at is null;
alter table trash_items add column moderated boolean not null default false;
alter table community_reports add column notice_id uuid references content_notices (id) on delete set null;
revoke all on content_notices, content_notice_decisions, account_moderation from academy_app;
do $$ begin
  if exists (select from pg_roles where rolname = 'academy_admin_core') then
    grant select on content_notices, content_notice_decisions, statements_of_reasons, account_moderation to academy_admin_core;
  end if;
end $$;
