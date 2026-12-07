create table creative_artifacts (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references creative_spaces(id) on delete cascade,
  owner_id uuid references creative_members(id) on delete set null,
  kind text not null check(kind in ('document','file','link','whiteboard','mermaid')),
  title text not null check(length(title) between 1 and 200),
  content jsonb not null default '{}',
  visibility text not null default 'private' check(visibility in ('private','space')),
  space_role text not null default 'viewer' check(space_role in ('viewer','editor')),
  archived boolean not null default false,
  revision integer not null default 1 check(revision > 0),
  source_version_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check(jsonb_typeof(content) = 'object'),
  check(octet_length(content::text) <= 8388608)
);
create index creative_artifacts_space on creative_artifacts(space_id, updated_at desc);
create index creative_artifacts_owner on creative_artifacts(owner_id);
create table creative_artifact_shares (
  artifact_id uuid not null references creative_artifacts(id) on delete cascade,
  member_id uuid not null references creative_members(id) on delete cascade,
  role text not null check(role in ('viewer','editor')),
  primary key(artifact_id, member_id)
);

create function creative_current_member_id(sid uuid) returns uuid
language sql stable security definer set search_path = pg_catalog, public as $$
  select m.id from creative_members m join creative_spaces s on s.id=m.space_id
  where s.id=sid and creative_member_role(sid) is not null and m.status='active'
    and case when s.scope='platform' then m.account_id=creative_account_id() else m.user_id=creative_user_id() end
$$;
create function creative_artifact_permission(a creative_artifacts, writing boolean default false) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select coalesce(
    creative_member_role(a.space_id) in ('owner','trainer','student','viewer')
    and (not writing or (not a.archived
      and creative_member_role(a.space_id) in ('owner','trainer','student')
      and exists(select 1 from creative_spaces s where s.id=a.space_id and s.status='active')))
    and (a.owner_id=creative_current_member_id(a.space_id)
      or (a.visibility='space' and (not writing or a.space_role='editor'))
      or exists(select 1 from creative_artifact_shares sh where sh.artifact_id=a.id
        and sh.member_id=creative_current_member_id(a.space_id) and (not writing or sh.role='editor'))), false)
$$;
create function creative_artifact_access(aid uuid, writing boolean default false) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select coalesce((select creative_artifact_permission(a, writing) from creative_artifacts a where a.id=aid), false)
$$;
create function creative_artifact_owner(aid uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select coalesce((select a.owner_id=creative_current_member_id(a.space_id)
    and creative_member_role(a.space_id) in ('owner','trainer','student','viewer')
    from creative_artifacts a where a.id=aid), false)
$$;

create function creative_artifact_identity() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if tg_op='INSERT' then
    if new.owner_id is null or not exists(select 1 from creative_members m where m.id=new.owner_id and m.space_id=new.space_id) then
      raise exception 'invalid artifact owner' using errcode='AC004';
    end if;
    return new;
  end if;
  if new.id<>old.id or new.space_id<>old.space_id or new.kind<>old.kind
    or new.owner_id is distinct from old.owner_id or new.source_version_id is distinct from old.source_version_id then
    if not(new.owner_id is null and old.owner_id is not null and not exists(select 1 from creative_members where id=old.owner_id)
      and new.id=old.id and new.space_id=old.space_id and new.kind=old.kind and new.source_version_id is not distinct from old.source_version_id) then
      raise exception 'artifact identity is immutable' using errcode='AC004';
    end if;
  end if;
  if (new.visibility<>old.visibility or new.space_role<>old.space_role or new.archived<>old.archived)
    and not creative_artifact_owner(old.id) then raise exception 'only the owner manages artifact sharing' using errcode='AC004'; end if;
  if (new.content<>old.content or new.title<>old.title) and not creative_artifact_permission(old, true) then
    raise exception 'artifact is read only' using errcode='AC004';
  end if;
  if old.archived and not new.archived and not exists(select 1 from creative_spaces where id=old.space_id and status='active') then
    raise exception 'space is archived' using errcode='AC004';
  end if;
  new.revision=old.revision+1;
  new.updated_at=now();
  return new;
end $$;
create trigger creative_artifact_identity before insert or update on creative_artifacts
  for each row execute function creative_artifact_identity();

create function creative_share_identity() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if not exists(select 1 from creative_artifacts a join creative_members m on m.space_id=a.space_id
      where a.id=new.artifact_id and m.id=new.member_id and m.status='active'
        and m.role in ('owner','trainer','student','viewer')) then
    raise exception 'share recipient must be an active creative member' using errcode='AC004';
  end if;
  return new;
end $$;
create trigger creative_share_identity before insert or update on creative_artifact_shares
  for each row execute function creative_share_identity();

alter table creative_artifacts enable row level security;
alter table creative_artifact_shares enable row level security;
grant select, insert, update, delete on creative_artifacts to academy_app;
grant select, insert, update, delete on creative_artifact_shares to academy_app;
create policy creative_artifacts_read on creative_artifacts for select using(creative_artifact_permission(creative_artifacts));
create policy creative_artifacts_create on creative_artifacts for insert with check(
  owner_id=creative_current_member_id(space_id) and creative_member_role(space_id) in ('owner','trainer','student')
  and visibility='private' and revision=1 and not archived
  and exists(select 1 from creative_spaces s where s.id=space_id and s.status='active')
);
create policy creative_artifacts_delete on creative_artifacts for delete using(creative_artifact_owner(id));
create policy creative_artifacts_update on creative_artifacts for update
  using(creative_artifact_owner(id) or creative_artifact_permission(creative_artifacts,true))
  with check(creative_artifact_owner(id) or creative_artifact_permission(creative_artifacts,true));
create policy creative_shares_read on creative_artifact_shares for select using(
  creative_artifact_owner(artifact_id) or exists(select 1 from creative_artifacts a where a.id=artifact_id and member_id=creative_current_member_id(a.space_id))
);
create policy creative_shares_write on creative_artifact_shares for all
  using(creative_artifact_owner(artifact_id)) with check(creative_artifact_owner(artifact_id));

create table creative_assets (
  id uuid primary key default gen_random_uuid(),
  artifact_id uuid not null references creative_artifacts(id) on delete cascade,
  uploaded_by uuid references creative_members(id) on delete set null,
  object_key text not null unique,
  filename text not null check(length(filename) between 1 and 255),
  mime text not null,
  state text not null default 'pending' check(state in ('pending','ready')),
  reserved_bytes integer not null check(reserved_bytes between 1 and 26214400),
  bytes integer check(bytes between 1 and 26214400),
  sha256 text check(sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  check(state='pending' or (bytes is not null and sha256 is not null))
);
create index creative_assets_artifact on creative_assets(artifact_id);
create index creative_assets_pending on creative_assets(created_at) where state='pending';
create function creative_asset_identity() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if tg_op='INSERT' then
    if not exists(select 1 from creative_artifacts a where a.id=new.artifact_id and new.uploaded_by=creative_current_member_id(a.space_id)) then
      raise exception 'invalid uploader' using errcode='AC004'; end if;
  elsif new.uploaded_by is null and old.uploaded_by is not null and not exists(select 1 from creative_members where id=old.uploaded_by)
    and (to_jsonb(new)-'uploaded_by')=(to_jsonb(old)-'uploaded_by') then return new;
  elsif new.id<>old.id or new.artifact_id<>old.artifact_id or new.object_key<>old.object_key
    or new.uploaded_by is distinct from old.uploaded_by or new.created_at<>old.created_at
    or new.filename<>old.filename or new.mime<>old.mime or new.reserved_bytes<>old.reserved_bytes
    or old.state='ready' then
    raise exception 'asset is immutable' using errcode='AC004';
  end if;
  return new;
end $$;
create trigger creative_asset_identity before insert or update on creative_assets for each row execute function creative_asset_identity();
alter table creative_assets enable row level security;
grant select, insert, update on creative_assets to academy_app;
create policy creative_assets_read on creative_assets for select using(creative_artifact_access(artifact_id));
create policy creative_assets_create on creative_assets for insert with check(creative_artifact_access(artifact_id,true) and state='pending');
create policy creative_assets_finish on creative_assets for update
  using(creative_artifact_access(artifact_id,true) and state='pending')
  with check(creative_artifact_access(artifact_id,true));

create table creative_versions (
  id uuid primary key default gen_random_uuid(),
  artifact_id uuid not null references creative_artifacts(id) on delete cascade,
  number integer not null check(number>0),
  revision integer not null check(revision>0),
  title text not null,
  kind text not null,
  content jsonb not null,
  manifest jsonb not null default '[]',
  sha256 text not null check(sha256 ~ '^[0-9a-f]{64}$'),
  created_by uuid references creative_members(id) on delete set null,
  created_at timestamptz not null default now(),
  unique(artifact_id,number),
  check(jsonb_typeof(manifest)='array')
);
alter table creative_versions enable row level security;
grant select, insert on creative_versions to academy_app;
create policy creative_versions_read on creative_versions for select using(creative_artifact_access(artifact_id));
create policy creative_versions_create on creative_versions for insert with check(
  creative_artifact_access(artifact_id,true) and exists(select 1 from creative_artifacts a where a.id=artifact_id
    and created_by=creative_current_member_id(a.space_id) and a.revision=creative_versions.revision and a.title=creative_versions.title and a.kind=creative_versions.kind and a.content=creative_versions.content)
);

revoke all on function creative_current_member_id(uuid), creative_artifact_permission(creative_artifacts,boolean),
  creative_artifact_access(uuid,boolean), creative_artifact_owner(uuid) from public;
grant execute on function creative_current_member_id(uuid), creative_artifact_permission(creative_artifacts,boolean),
  creative_artifact_access(uuid,boolean), creative_artifact_owner(uuid) to academy_app;
