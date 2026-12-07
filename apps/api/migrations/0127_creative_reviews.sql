create table creative_version_settings (
  version_id uuid primary key references creative_versions(id) on delete cascade,
  revision integer not null default 1 check(revision>0),
  space_read boolean not null default false,
  space_comment boolean not null default false,
  space_derive boolean not null default false,
  check(space_read or (not space_comment and not space_derive))
);
create table creative_version_grants (
  version_id uuid not null references creative_versions(id) on delete cascade,
  member_id uuid not null references creative_members(id) on delete cascade,
  comment boolean not null default false,
  derive boolean not null default false,
  expires_at timestamptz,
  primary key(version_id,member_id)
);
create function creative_init_version_settings() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  insert into creative_version_settings(version_id) values(new.id);
  return new;
end $$;
create trigger creative_init_version_settings after insert on creative_versions
for each row execute function creative_init_version_settings();
insert into creative_version_settings(version_id) select id from creative_versions;

create function creative_version_access(vid uuid, operation text default 'read') returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
  select coalesce((select creative_member_role(a.space_id) in ('owner','trainer','student','viewer')
    and operation in ('read','comment','derive')
    and (operation='read' or (s.status='active' and creative_member_role(a.space_id) in ('owner','trainer','student')))
    and (a.owner_id=creative_current_member_id(a.space_id)
      or (operation='read' and creative_artifact_permission(a))
      or (cfg.space_read and (operation='read' or operation='comment' and cfg.space_comment or operation='derive' and cfg.space_derive))
      or exists(select 1 from creative_version_grants g where g.version_id=v.id
        and g.member_id=creative_current_member_id(a.space_id)
        and (g.expires_at is null or g.expires_at>now())
        and (operation='read' or operation='comment' and g.comment or operation='derive' and g.derive)))
    from creative_versions v join creative_artifacts a on a.id=v.artifact_id
    join creative_spaces s on s.id=a.space_id join creative_version_settings cfg on cfg.version_id=v.id
    where v.id=vid),false)
$$;
create function creative_version_owner(vid uuid) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
  select coalesce((select creative_artifact_owner(v.artifact_id) from creative_versions v where v.id=vid),false)
$$;
create function creative_version_space(vid uuid) returns uuid
language sql stable security definer set search_path=pg_catalog,public as $$
  select a.space_id from creative_versions v join creative_artifacts a on a.id=v.artifact_id
  where v.id=vid and creative_version_access(vid)
$$;
create function creative_review_ids(sid uuid) returns setof uuid
language sql stable security definer set search_path=pg_catalog,public as $$
  select v.id from creative_artifacts a join creative_versions v on v.artifact_id=a.id
  where a.space_id=sid and creative_member_role(sid) in ('owner','trainer','student','viewer')
    and creative_version_access(v.id)
$$;
create function creative_version_asset_access(fid uuid) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
  select exists(select 1 from creative_assets f join creative_versions v on v.artifact_id=f.artifact_id
    where f.id=fid and f.state='ready'
      and v.manifest @> jsonb_build_array(jsonb_build_object('id',f.id::text))
      and creative_version_access(v.id))
$$;
create policy creative_versions_review_read on creative_versions for select using(creative_version_access(id));
create policy creative_assets_review_read on creative_assets for select using(creative_version_asset_access(id));
alter table creative_version_settings enable row level security;
alter table creative_version_grants enable row level security;
grant select,update on creative_version_settings to academy_app;
grant select,insert,delete on creative_version_grants to academy_app;
create policy creative_version_settings_owner on creative_version_settings for all
using(creative_version_owner(version_id)) with check(creative_version_owner(version_id));
create policy creative_version_grants_owner on creative_version_grants for all
using(creative_version_owner(version_id)) with check(creative_version_owner(version_id));
create function creative_version_settings_identity() returns trigger
language plpgsql as $$
begin
  if new.version_id<>old.version_id then raise exception 'version identity is immutable' using errcode='AC004'; end if;
  new.revision=old.revision+1; return new;
end $$;
create trigger creative_version_settings_identity before update on creative_version_settings
for each row execute function creative_version_settings_identity();
create function creative_version_grant_identity() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if not exists(select 1 from creative_members m where m.id=new.member_id
    and m.space_id=creative_version_space(new.version_id) and m.status='active'
    and m.role in ('owner','trainer','student','viewer')
    and (m.role<>'viewer' or (not new.comment and not new.derive))) then
    raise exception 'invalid version recipient' using errcode='AC004';
  end if;
  return new;
end $$;
create trigger creative_version_grant_identity before insert on creative_version_grants
for each row execute function creative_version_grant_identity();

create table creative_feedback (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references creative_versions(id) on delete cascade,
  author_id uuid references creative_members(id) on delete set null,
  body text not null check(length(body) between 1 and 5000),
  anchor jsonb,
  resolved boolean not null default false,
  revision integer not null default 1 check(revision>0),
  created_at timestamptz not null default now()
);
create index creative_feedback_version on creative_feedback(version_id,created_at);
create function creative_feedback_identity() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if tg_op='INSERT' then
    if new.author_id is distinct from creative_current_member_id(creative_version_space(new.version_id)) then
      raise exception 'invalid feedback author' using errcode='AC004'; end if;
    if new.anchor is not null and not exists(select 1 from creative_versions v,
      jsonb_array_elements(v.manifest) f where v.id=new.version_id and f->>'id'=new.anchor->>'assetId'
      and f->>'mime' in ('image/png','image/jpeg','image/webp','application/pdf')
      and (f->>'mime'='application/pdf' or (new.anchor->>'page')::int=1)
      and (new.anchor->>'page')::int between 1 and 10000
      and (new.anchor->>'x')::numeric>=0 and (new.anchor->>'y')::numeric>=0
      and (new.anchor->>'width')::numeric>0 and (new.anchor->>'height')::numeric>0
      and (new.anchor->>'x')::numeric+(new.anchor->>'width')::numeric<=1.000001
      and (new.anchor->>'y')::numeric+(new.anchor->>'height')::numeric<=1.000001
    ) then raise exception 'invalid feedback anchor' using errcode='AC004'; end if;
    return new;
  end if;
  if new.author_id is null and old.author_id is not null and not exists(select 1 from creative_members where id=old.author_id)
    and (to_jsonb(new)-'author_id')=(to_jsonb(old)-'author_id') then return new; end if;
  if (to_jsonb(new)-'resolved'-'revision')<>(to_jsonb(old)-'resolved'-'revision') then
    raise exception 'feedback is immutable' using errcode='AC004'; end if;
  new.revision=old.revision+1; return new;
end $$;
create trigger creative_feedback_identity before insert or update on creative_feedback
for each row execute function creative_feedback_identity();
alter table creative_feedback enable row level security;
grant select,insert,update on creative_feedback to academy_app;
create policy creative_feedback_read on creative_feedback for select using(creative_version_access(version_id));
create policy creative_feedback_create on creative_feedback for insert with check(
  creative_version_access(version_id,'comment') and not resolved and revision=1
  and author_id=creative_current_member_id(creative_version_space(version_id))
);
create policy creative_feedback_resolve on creative_feedback for update
using(creative_version_access(version_id,'comment') and
  (creative_version_owner(version_id) or author_id=creative_current_member_id(creative_version_space(version_id))))
with check(creative_version_access(version_id,'comment') and
  (creative_version_owner(version_id) or author_id=creative_current_member_id(creative_version_space(version_id))));
revoke all on function creative_version_access(uuid,text),creative_version_owner(uuid),
  creative_version_space(uuid),creative_version_asset_access(uuid),creative_review_ids(uuid) from public;
grant execute on function creative_version_access(uuid,text),creative_version_owner(uuid),
  creative_version_space(uuid),creative_version_asset_access(uuid),creative_review_ids(uuid) to academy_app;
