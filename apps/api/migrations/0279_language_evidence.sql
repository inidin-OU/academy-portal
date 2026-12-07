create table language_evidence (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenants (id) on delete cascade,
  user_id         uuid not null references users (id) on delete cascade,
  language        text not null check (language ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  session_id      uuid references language_sessions (id) on delete set null,
  skill           text not null check (skill in ('listening', 'reading', 'speaking', 'writing', 'interaction', 'pronunciation', 'vocabulary', 'grammar')),
  level           text not null check (level in ('pre_a1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
  stage           text not null check (stage in ('met', 'helped', 'alone', 'again')),
  reliability     text not null check (reliability in ('high', 'medium', 'low')),
  detail          jsonb not null,
  model           text,
  observed_at     timestamptz not null default now(),
  next_review_at  timestamptz not null
);
create index language_evidence_mine on language_evidence (user_id, language, next_review_at);
alter table language_sessions add column learned jsonb;

alter table language_evidence enable row level security;
alter table language_evidence force row level security;
create policy tenant_isolation on language_evidence
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
create policy companion_owner on language_evidence as restrictive
  using (user_id = app_user_id())
  with check (user_id = app_user_id());
grant select, insert, update, delete on language_evidence to academy_app;
