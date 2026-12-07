create table creative_boards (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references creative_spaces (id) on delete cascade,
  title text not null check (length(title) between 1 and 200),
  kind text not null check (kind in ('person', 'class', 'presentation')),
  everyone_adds boolean not null default false,
  created_by uuid references creative_members (id) on delete set null,
  created_at timestamptz not null default now(),
  archived boolean not null default false
);
create index creative_boards_space on creative_boards (space_id);
create table creative_board_writers (
  board_id uuid not null references creative_boards (id) on delete cascade,
  member_id uuid not null references creative_members (id) on delete cascade,
  primary key (board_id, member_id)
);
create index creative_board_writers_member on creative_board_writers (member_id);

alter table creative_boards enable row level security;
alter table creative_board_writers enable row level security;
grant select, insert, update, delete on creative_boards, creative_board_writers to academy_app;
create policy creative_boards_read on creative_boards for select using (creative_member_role(space_id) is not null);
create policy creative_boards_write on creative_boards for all
  using (creative_manages_space(space_id)) with check (creative_manages_space(space_id));
create policy creative_board_writers_read on creative_board_writers for select
  using (exists (select 1 from creative_boards b where b.id = board_id and creative_member_role(b.space_id) is not null));
create policy creative_board_writers_write on creative_board_writers for all
  using (exists (select 1 from creative_boards b where b.id = board_id and creative_manages_space(b.space_id)))
  with check (exists (select 1 from creative_boards b join creative_members m on m.space_id = b.space_id
    where b.id = board_id and m.id = member_id and creative_manages_space(b.space_id)));
alter table creative_artifacts
  add column board_id uuid references creative_boards (id) on delete cascade,
  add constraint creative_artifacts_board check (board_id is null or canvas_role in ('person', 'class'));
drop index creative_canvas_person;
create unique index creative_canvas_person on creative_artifacts (space_id, owner_id) where canvas_role = 'person' and board_id is null;
create unique index creative_canvas_board_person on creative_artifacts (board_id, owner_id) where canvas_role = 'person' and board_id is not null;
drop index creative_canvas_class;
create unique index creative_canvas_class on creative_artifacts (space_id) where canvas_role = 'class' and board_id is null;
create unique index creative_canvas_board_class on creative_artifacts (board_id) where canvas_role = 'class' and board_id is not null;
create or replace function creative_canvas_identity() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare role text; board creative_boards;
begin
  if tg_op='UPDATE' then
    if new.canvas_role is distinct from old.canvas_role
      or (new.canvas_group_id is distinct from old.canvas_group_id and new.canvas_group_id is not null)
      or new.board_id is distinct from old.board_id then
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
  if new.board_id is not null then
    select * into board from creative_boards where id=new.board_id;
    if not found or board.space_id<>new.space_id or board.archived
      or (board.kind='person')<>(new.canvas_role='person') then
      raise exception 'invalid canvas board' using errcode='AC004';
    end if;
  end if;
  return new;
end $$;
create or replace function creative_artifact_permission(a creative_artifacts, writing boolean default false) returns boolean
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare m creative_members; p creative_projects; owner_role text; same_group boolean; trainer boolean; board creative_boards;
begin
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
do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid = 'creative_assets'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%26214400%' loop
    execute format('alter table creative_assets drop constraint %I', c.conname);
  end loop;
end $$;
alter table creative_assets
  add constraint creative_assets_reserved_bytes_check check (reserved_bytes between 1 and 52428800),
  add constraint creative_assets_bytes_check check (bytes between 1 and 52428800);
