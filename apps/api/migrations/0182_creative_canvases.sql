alter table creative_artifacts
  add column canvas_role text check (canvas_role in ('person', 'group', 'class')),
  add column canvas_group_id uuid references creative_project_groups (id) on delete set null,
  add constraint creative_artifacts_canvas_kind check (canvas_role is null or kind = 'whiteboard'),
  add constraint creative_artifacts_canvas_group check (canvas_group_id is null or canvas_role = 'group');
create unique index creative_canvas_person on creative_artifacts (space_id, owner_id) where canvas_role = 'person';
create unique index creative_canvas_class on creative_artifacts (space_id) where canvas_role = 'class';
create unique index creative_canvas_group on creative_artifacts (canvas_group_id) where canvas_role = 'group';
create function creative_canvas_identity() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare role text;
begin
  if tg_op='UPDATE' then
    if new.canvas_role is distinct from old.canvas_role
      or (new.canvas_group_id is distinct from old.canvas_group_id and new.canvas_group_id is not null) then
      raise exception 'canvas role is immutable' using errcode='AC004';
    end if;
    return new;
  end if;
  if new.canvas_role is null then return new; end if;
  select m.role into role from creative_members m where m.id=new.owner_id;
  if new.canvas_role in ('class','group') and role not in ('owner','trainer') then
    raise exception 'only trainers make shared canvases' using errcode='AC004';
  end if;
  if new.canvas_role='group' and (new.canvas_group_id is null or not exists(select 1 from creative_project_groups g join creative_projects p on p.id=g.project_id
      where g.id=new.canvas_group_id and p.space_id=new.space_id)) then
    raise exception 'invalid canvas group' using errcode='AC004';
  end if;
  return new;
end $$;
create trigger creative_canvas_identity before insert or update on creative_artifacts
  for each row execute function creative_canvas_identity();
create or replace function creative_artifact_permission(a creative_artifacts, writing boolean default false) returns boolean
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare m creative_members; p creative_projects; owner_role text; same_group boolean; trainer boolean;
begin
  writing=coalesce(writing,true);
  m=creative_principal_member(a.space_id);
  if m.id is null or m.role not in ('owner','trainer','student','viewer') then return false; end if;
  if writing and (a.archived or m.role not in ('owner','trainer','student')
    or not exists(select 1 from creative_spaces where id=a.space_id and status='active')) then return false; end if;
  trainer=m.role in ('owner','trainer');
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
create or replace function creative_version_access(vid uuid, operation text default 'read') returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
  select coalesce((select creative_member_role(a.space_id) in ('owner','trainer','student','viewer')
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
