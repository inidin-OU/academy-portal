-- backup before: mentor_conversations, mentor_messages, companion_memories, companion_summaries, companion_settings, companion_wishes, companion_notices, companion_path_steps, companion_placements, companion_career, companion_watchers, companion_jobs, companion_vault_pending, language_profiles, language_sessions, language_evidence, learner_profiles, course_orders

alter table mentor_conversations add column if not exists context_tenant_id uuid references tenants (id) on delete set null;
update mentor_conversations set context_tenant_id = tenant_id
  where context_tenant_id is null and (course_id is not null or scope = 'knowledge');

create table if not exists companion_merge_pending (
  user_id     uuid primary key references users (id) on delete cascade,
  account_id  uuid not null references accounts (id) on delete cascade,
  queued_at   timestamptz not null default now()
);

insert into companion_merge_pending (user_id, account_id)
select u.id, u.account_id
from users u join accounts a on a.id = u.account_id and a.tenant_id is null
where u.external and u.erased_at is null
  and not exists (select 1 from personal_academies p where p.tenant_id = u.tenant_id)
  and (
    exists (select 1 from mentor_conversations x where x.user_id = u.id)
    or exists (select 1 from companion_memories x where x.user_id = u.id)
    or exists (select 1 from companion_settings x where x.user_id = u.id)
    or exists (select 1 from companion_wishes x where x.user_id = u.id)
    or exists (select 1 from companion_notices x where x.user_id = u.id)
    or exists (select 1 from companion_path_steps x where x.user_id = u.id)
    or exists (select 1 from companion_placements x where x.user_id = u.id)
    or exists (select 1 from companion_career x where x.user_id = u.id)
    or exists (select 1 from companion_jobs x where x.user_id = u.id)
    or exists (select 1 from language_profiles x where x.user_id = u.id)
    or exists (select 1 from language_sessions x where x.user_id = u.id)
    or exists (select 1 from language_evidence x where x.user_id = u.id)
    or exists (select 1 from learner_profiles x where x.user_id = u.id)
    or exists (select 1 from course_orders x where x.user_id = u.id and x.pay <> 'organisation')
  )
on conflict (user_id) do nothing;
