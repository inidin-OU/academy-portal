alter table trash_items drop constraint trash_items_kind_check;
alter table trash_items add constraint trash_items_kind_check check (kind in (
  'presentation', 'video', 'whiteboard', 'diagram', 'question_bank', 'slide_design', 'note', 'pro_document', 'pro_deck', 'community_post',
  'learning_object', 'course_module', 'course_file', 'collab_doc', 'mentoring_file', 'live_file', 'translation_document',
  'lab_project', 'git_repo', 'creative_draft'));
do $$
declare t text;
begin
  foreach t in array array['learning_objects', 'course_modules', 'course_files', 'collab_docs', 'mentoring_files', 'live_session_files',
                           'translation_documents', 'lab_projects', 'git_repos', 'creative_artifacts'] loop
    execute format('alter table %I add column trashed_at timestamptz', t);
    execute format(
      'create policy trash_hidden on %I as restrictive
         using (trashed_at is null or current_setting(''app.trash'', true) = ''on'')
         with check (trashed_at is null or current_setting(''app.trash'', true) = ''on'')',
      t);
  end loop;
end $$;
do $$
declare c record;
begin
  for c in select conname, conrelid::regclass::text as tab from pg_constraint
      where contype = 'u' and conrelid in ('learning_objects'::regclass, 'course_modules'::regclass)
        and pg_get_constraintdef(oid) in ('UNIQUE (module_id, "position")', 'UNIQUE (course_id, "position")') loop
    execute format('alter table %I drop constraint %I', c.tab, c.conname);
  end loop;
end $$;
create unique index learning_objects_position_idx on learning_objects (module_id, position) where trashed_at is null;
create unique index course_modules_position_idx on course_modules (course_id, position) where trashed_at is null;
create index learning_objects_trashed_idx on learning_objects (module_id) where trashed_at is not null;
create or replace function creative_artifact_permission(a creative_artifacts, writing boolean default false) returns boolean
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare m creative_members; p creative_projects; owner_role text; same_group boolean; trainer boolean; board creative_boards;
begin
  if a.trashed_at is not null and coalesce(current_setting('app.trash', true), '') <> 'on' then return false; end if;
  writing=coalesce(writing,true);
  m=creative_principal_member(a.space_id);
  if m.id is null or m.role not in ('owner','trainer','student','viewer') then return false; end if;
  if writing and (a.archived or m.role not in ('owner','trainer','student')
    or not exists(select 1 from creative_spaces where id=a.space_id and status='active')) then return false; end if;
  trainer=m.role in ('owner','trainer');
  if a.board_id is not null then
    select * into board from creative_boards where id=a.board_id;
    if writing and board.archived then return false; end if;
    if board.kind='presentation' then
      return not writing or trainer or board.everyone_adds
        or exists(select 1 from creative_board_writers w where w.board_id=board.id and w.member_id=m.id);
    end if;
  end if;
  if a.canvas_role='class' then return true; end if;
  if a.canvas_role='group' then
    return trainer or exists(select 1 from creative_project_group_members where group_id=a.canvas_group_id and member_id=m.id);
  end if;
  if a.owner_id=m.id then return true; end if;
  if a.canvas_role='person' then
    if writing then return false; end if;
    return trainer or exists(select 1 from creative_spaces where id=a.space_id and default_work_mode='open');
  end if;
  if a.project_id is not null then
    select * into p from creative_projects where id=a.project_id;
    if found then
      select role into owner_role from creative_members where id=a.owner_id;
      if owner_role in ('owner','trainer') then
        return not writing or (a.visibility='space' and a.space_role='editor');
      end if;
      same_group = p.work_mode='groups' and exists(select 1 from creative_project_group_members mine
        join creative_project_group_members theirs on theirs.group_id=mine.group_id
        where mine.project_id=p.id and mine.member_id=m.id and theirs.member_id=a.owner_id);
      if writing then
        return same_group or (p.work_mode='open' and ((a.visibility='space' and a.space_role='editor')
          or exists(select 1 from creative_artifact_shares where artifact_id=a.id and member_id=m.id and role='editor')));
      end if;
      return trainer or p.gallery_open or p.work_mode='open' or same_group;
    end if;
  end if;
  return coalesce((a.visibility='space' and (not writing or a.space_role='editor'))
    or exists(select 1 from creative_artifact_shares where artifact_id=a.id and member_id=m.id and (not writing or role='editor')),false);
end $$;

create or replace function creative_artifact_owner(aid uuid) returns boolean
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare a creative_artifacts; m creative_members;
begin
  select * into a from creative_artifacts where id=aid;
  if not found then return false; end if;
  if a.trashed_at is not null and coalesce(current_setting('app.trash', true), '') <> 'on' then return false; end if;
  m=creative_principal_member(a.space_id);
  return coalesce(m.id=a.owner_id and m.role in ('owner','trainer','student','viewer'),false);
end $$;

create or replace function creative_version_access(vid uuid, operation text default 'read') returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
  select coalesce((select (a.trashed_at is null or coalesce(current_setting('app.trash', true), '') = 'on')
    and creative_member_role(a.space_id) in ('owner','trainer','student','viewer')
    and operation in ('read','comment','derive')
    and (operation='read' or (s.status='active' and creative_member_role(a.space_id) in ('owner','trainer','student')))
    and (a.owner_id=creative_current_member_id(a.space_id)
      or (operation='read' and creative_artifact_permission(a))
      or ((a.project_id is not null or a.canvas_role is not null) and operation='comment' and creative_artifact_permission(a))
      or ((a.project_id is null or creative_project_open(a.project_id)) and (
        (cfg.space_read and (operation='read' or operation='comment' and cfg.space_comment or operation='derive' and cfg.space_derive))
        or exists(select 1 from creative_version_grants g where g.version_id=v.id
          and g.member_id=creative_current_member_id(a.space_id)
          and (g.expires_at is null or g.expires_at>now())
          and (operation='read' or operation='comment' and g.comment or operation='derive' and g.derive)))))
    from creative_versions v join creative_artifacts a on a.id=v.artifact_id
    join creative_spaces s on s.id=a.space_id join creative_version_settings cfg on cfg.version_id=v.id
    where v.id=vid),false)
$$;
create or replace function creative_draft_count(sid uuid) returns integer
language sql stable security definer set search_path=pg_catalog,public as $$
  select ((select count(*) from creative_artifacts where space_id=sid and owner_id=creative_current_member_id(sid) and trashed_at is null)
    +(select count(*) from creative_variant_jobs where space_id=sid and member_id=creative_current_member_id(sid) and state in ('queued','working')))::int
$$;
create or replace function creative_erase_member_content() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  delete from creative_artifacts a where a.owner_id=old.id and (a.trashed_at is not null or (a.visibility='private'
    and not exists(select 1 from creative_artifact_shares s where s.artifact_id=a.id)));
  return old;
end $$;
