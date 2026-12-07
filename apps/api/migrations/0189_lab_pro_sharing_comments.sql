alter table lab_projects alter column tenant_id drop not null, alter column owner_id drop not null;
alter table lab_projects add column account_id uuid references accounts (id) on delete cascade;
alter table lab_projects add constraint lab_projects_owner check (
  (owner_id is not null and tenant_id is not null and account_id is null)
  or (owner_id is null and tenant_id is null and account_id is not null and task_id is null));
create index lab_projects_account_idx on lab_projects (account_id, updated_at desc) where account_id is not null;
alter table lab_project_versions alter column tenant_id drop not null;
create table lab_project_members (
  project_id  uuid not null references lab_projects (id) on delete cascade,
  tenant_id   uuid not null references tenants (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  role        text not null check (role in ('editor', 'viewer')),
  added_at    timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index lab_project_members_user_idx on lab_project_members (user_id);
alter table collab_docs add column lab_project_id uuid references lab_projects (id) on delete cascade;
alter table collab_docs drop constraint collab_docs_kind_check;
alter table collab_docs add constraint collab_docs_kind_check check (kind in ('doc', 'board', 'code', 'lab'));
alter table collab_docs drop constraint collab_docs_owner;
alter table collab_docs add constraint collab_docs_owner check (num_nonnulls(hub_id, mentoring_workspace_id, lab_project_id) = 1);
create unique index collab_docs_lab_project_idx on collab_docs (lab_project_id) where lab_project_id is not null;
create table lab_submission_comments (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenants (id) on delete cascade,
  submission_id  uuid not null references lab_task_submissions (id) on delete cascade,
  file           text not null check (file ~ '^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$'),
  line           int not null check (line between 1 and 100000),
  body           text not null check (length(body) between 1 and 5000),
  author_id      uuid references users (id) on delete set null,
  created_at     timestamptz not null default now()
);
create index lab_submission_comments_submission_idx on lab_submission_comments (submission_id, file, line);
create table lab_task_threads (
  task_id          uuid not null references lab_class_tasks (id) on delete cascade,
  user_id          uuid not null references users (id) on delete cascade,
  tenant_id        uuid not null references tenants (id) on delete cascade,
  conversation_id  uuid not null references conversations (id) on delete cascade,
  primary key (task_id, user_id)
);

do $$
declare t text;
begin
  foreach t in array array['lab_project_members', 'lab_submission_comments', 'lab_task_threads'] loop
    execute format('alter table %I enable row level security', t);
    execute format($p$create policy tenant_isolation on %I
      using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
