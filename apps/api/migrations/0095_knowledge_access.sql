create table knowledge_principals (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenants (id) on delete cascade,
  kind            text not null check (kind in ('user', 'group', 'label', 'everyone')),
  system          text not null,
  external_id     text not null,
  display_name    text,
  access_relevant boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (tenant_id, kind, system, external_id)
);
alter table knowledge_documents add column access_known boolean not null default false;

create table knowledge_document_access (
  tenant_id     uuid not null references tenants (id) on delete cascade,
  document_id   uuid not null references knowledge_documents (id) on delete cascade,
  principal_id  uuid not null references knowledge_principals (id) on delete cascade,
  role          text not null check (role in ('reader', 'label')),
  primary key (document_id, principal_id, role)
);
create index knowledge_document_access_principal_idx on knowledge_document_access (principal_id);
create table knowledge_person_principals (
  tenant_id    uuid not null references tenants (id) on delete cascade,
  user_id      uuid not null references users (id) on delete cascade,
  kind         text not null,
  system       text not null,
  external_id  text not null,
  via          text not null check (via in ('email', 'directory', 'team', 'mapping')),
  primary key (user_id, kind, system, external_id, via)
);
create index knowledge_person_principals_match_idx on knowledge_person_principals (kind, system, external_id);
alter table users add column knowledge_principals_at timestamptz;
create table knowledge_principal_teams (
  tenant_id     uuid not null references tenants (id) on delete cascade,
  principal_id  uuid not null references knowledge_principals (id) on delete cascade,
  team_id       uuid not null references teams (id) on delete cascade,
  primary key (principal_id, team_id)
);
create table knowledge_trainer_scopes (
  tenant_id      uuid not null references tenants (id) on delete cascade,
  user_id        uuid primary key references users (id) on delete cascade,
  all_knowledge  boolean not null default false,
  updated_by     uuid references users (id) on delete set null,
  updated_at     timestamptz not null default now()
);
create table knowledge_trainer_scope_items (
  tenant_id     uuid not null references tenants (id) on delete cascade,
  user_id       uuid not null references users (id) on delete cascade,
  principal_id  uuid not null references knowledge_principals (id) on delete cascade,
  primary key (user_id, principal_id)
);

do $$
declare t text;
begin
  foreach t in array array['knowledge_principals', 'knowledge_document_access', 'knowledge_person_principals', 'knowledge_principal_teams',
                           'knowledge_trainer_scopes', 'knowledge_trainer_scope_items'] loop
    execute format('alter table %I enable row level security', t);
    execute format($p$create policy tenant_isolation on %I
      using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;
create function knowledge_reader_ok(p_doc uuid, p_user uuid) returns boolean language sql stable as $$
  select exists (
    select 1 from knowledge_document_access a join knowledge_principals pr on pr.id = a.principal_id
    where a.document_id = p_doc and a.role = 'reader'
      and (pr.kind = 'everyone' or exists (
        select 1 from knowledge_person_principals pp
        where pp.user_id = p_user and pp.kind = pr.kind and pp.system = pr.system and pp.external_id = pr.external_id))
  )
$$;
create function knowledge_labels_ok(p_doc uuid, p_user uuid) returns boolean language sql stable as $$
  select not exists (
    select 1 from knowledge_document_access a join knowledge_principals pr on pr.id = a.principal_id
    where a.document_id = p_doc and a.role = 'label' and pr.access_relevant
      and not exists (
        select 1 from knowledge_person_principals pp
        where pp.user_id = p_user and pp.kind = pr.kind and pp.system = pr.system and pp.external_id = pr.external_id)
  )
$$;
create function knowledge_person_can_read(p_doc uuid, p_user uuid) returns boolean language sql stable as $$
  select coalesce((
    select (s.audience_all or exists (
              select 1 from knowledge_source_classes sc join class_members cm on cm.class_id = sc.class_id
              where sc.source_id = s.id and cm.user_id = p_user))
       and (not d.access_known or (knowledge_reader_ok(d.id, p_user) and knowledge_labels_ok(d.id, p_user)))
    from knowledge_documents d join knowledge_sources s on s.id = d.source_id
    where d.id = p_doc
  ), false)
$$;
create function knowledge_trainer_can_read(p_doc uuid, p_user uuid) returns boolean language sql stable as $$
  select knowledge_person_can_read(p_doc, p_user)
    or exists (select 1 from knowledge_trainer_scopes ts where ts.user_id = p_user and ts.all_knowledge)
    or exists (
      select 1 from knowledge_documents d
      where d.id = p_doc and d.access_known
        and exists (
          select 1 from knowledge_document_access a join knowledge_trainer_scope_items i on i.principal_id = a.principal_id
          where a.document_id = d.id and a.role = 'reader' and i.user_id = p_user)
        and not exists (
          select 1 from knowledge_document_access a join knowledge_principals pr on pr.id = a.principal_id
          where a.document_id = d.id and a.role = 'label' and pr.access_relevant
            and not exists (select 1 from knowledge_trainer_scope_items i where i.user_id = p_user and i.principal_id = a.principal_id)
            and not exists (select 1 from knowledge_person_principals pp
                            where pp.user_id = p_user and pp.kind = pr.kind and pp.system = pr.system and pp.external_id = pr.external_id))
    )
$$;
