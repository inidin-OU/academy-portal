create table creative_variant_jobs(
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references creative_spaces(id) on delete cascade,
  member_id uuid not null references creative_members(id) on delete cascade,
  request_id uuid not null,
  source_version_id uuid not null,
  source_sha256 text not null check(source_sha256 ~ '^[0-9a-f]{64}$'),
  artifact_id uuid not null unique,
  title text not null check(length(title) between 1 and 200),
  files jsonb not null check(jsonb_typeof(files)='array' and jsonb_array_length(files)<=200 and octet_length(files::text)<=262144),
  reserved_bytes integer not null check(reserved_bytes between 0 and 104857600),
  state text not null default 'queued' check(state in ('queued','working','done','failed','cancelled')),
  attempts integer not null default 0,
  lease_id uuid,
  lease_until timestamptz,
  retry_at timestamptz not null default now(),
  error_code text check(error_code in ('access','integrity','storage','expired')),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique(member_id,request_id)
);
create index creative_variants_queue on creative_variant_jobs(retry_at) where state in ('queued','working');
create index creative_variants_member on creative_variant_jobs(member_id,created_at desc);
create function creative_variant_owner(j creative_variant_jobs) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
  select coalesce(j.member_id=creative_current_member_id(j.space_id),false)
$$;
create function creative_variant_identity() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare f jsonb;
begin
  if tg_op='INSERT' then
    if new.state<>'queued' or new.attempts<>0 or new.lease_id is not null or new.lease_until is not null
      or new.finished_at is not null or new.error_code is not null
      or not exists(select 1 from creative_versions v where v.id=new.source_version_id
        and v.sha256=new.source_sha256 and creative_version_space(v.id)=new.space_id
        and creative_version_access(v.id,'derive')) then
      raise exception 'invalid variant source' using errcode='AC004';
    end if;
    if new.reserved_bytes<>(select coalesce(sum((e->>'bytes')::int),0) from jsonb_array_elements(new.files) e)
      or jsonb_array_length(new.files)<>(select jsonb_array_length(manifest) from creative_versions where id=new.source_version_id)
      or (select count(distinct e->>'id') from jsonb_array_elements(new.files) e)<>jsonb_array_length(new.files)
      or (select count(distinct e->>'sourceId') from jsonb_array_elements(new.files) e)<>jsonb_array_length(new.files) then
      raise exception 'invalid copy reservation' using errcode='AC004';
    end if;
    for f in select * from jsonb_array_elements(new.files) loop
      if f->>'objectKey'<>'creative/'||new.space_id||'/'||new.artifact_id||'/'||(f->>'id')
        or (f->>'id')::uuid is null
        or not exists(select 1 from creative_versions v,jsonb_array_elements(v.manifest) m
          where v.id=new.source_version_id and m->>'id'=f->>'sourceId' and m->>'sha256'=f->>'sha256'
            and m->>'bytes'=f->>'bytes' and m->>'filename'=f->>'filename' and m->>'mime'=f->>'mime') then
        raise exception 'invalid copy file' using errcode='AC004';
      end if;
    end loop;
    return new;
  end if;
  if (to_jsonb(new)-'state'-'attempts'-'lease_id'-'lease_until'-'retry_at'-'error_code'-'finished_at')
    <>(to_jsonb(old)-'state'-'attempts'-'lease_id'-'lease_until'-'retry_at'-'error_code'-'finished_at') then
    raise exception 'copy identity is immutable' using errcode='AC004';
  end if;
  if current_setting('role',true)='academy_app' then
    if (to_jsonb(new)-'state'-'finished_at')<>(to_jsonb(old)-'state'-'finished_at')
      or old.state not in ('queued','working') or new.state not in ('cancelled','done') then
      raise exception 'invalid copy transition' using errcode='AC004';
    end if;
    if new.state='done' and (old.state<>'working' or old.lease_until<=now()
      or not creative_version_access(old.source_version_id,'derive')
      or not exists(select 1 from creative_artifacts a join creative_versions v on v.id=old.source_version_id
        where a.id=old.artifact_id and a.space_id=old.space_id and a.owner_id=old.member_id
          and a.source_version_id=v.id and a.kind=v.kind and a.content=v.content and a.title=old.title
          and a.visibility='private' and v.sha256=old.source_sha256)
      or exists(select 1 from jsonb_array_elements(old.files) file_row where not exists(
        select 1 from creative_assets a where a.id=(file_row->>'id')::uuid and a.artifact_id=old.artifact_id
          and a.object_key=file_row->>'objectKey' and a.state='ready' and a.sha256=file_row->>'sha256'
          and a.bytes=(file_row->>'bytes')::int))) then
      raise exception 'copy is not complete' using errcode='AC004';
    end if;
    new.finished_at=now();
    if new.state='done' then new.error_code=null; end if;
  end if;
  return new;
end $$;
create trigger creative_variant_identity before insert or update on creative_variant_jobs
for each row execute function creative_variant_identity();
alter table creative_variant_jobs enable row level security;
grant select,insert,update on creative_variant_jobs to academy_app;
create policy creative_variant_read on creative_variant_jobs for select using(creative_variant_owner(creative_variant_jobs));
create policy creative_variant_create on creative_variant_jobs for insert with check(
  creative_variant_owner(creative_variant_jobs) and creative_member_role(space_id) in ('owner','trainer','student')
  and creative_version_access(source_version_id,'derive')
  and exists(select 1 from creative_spaces s where s.id=space_id and s.status='active'));
create policy creative_variant_update on creative_variant_jobs for update
  using(creative_variant_owner(creative_variant_jobs) and state in ('queued','working'))
  with check(creative_variant_owner(creative_variant_jobs) and state in ('cancelled','done'));

create function creative_variant_cleanup() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare f jsonb;
begin
  if (tg_op='DELETE' and old.state<>'done') or (tg_op='UPDATE' and old.state in ('queued','working') and new.state in ('failed','cancelled')) then
    for f in select * from jsonb_array_elements(old.files) loop
      insert into creative_asset_cleanup(object_key,bytes,retry_at)
        values(f->>'objectKey',(f->>'bytes')::int,case when old.state='working'
          then greatest(now(),old.lease_until+interval '1 minute') else now() end)
        on conflict(object_key) do update set retry_at=greatest(creative_asset_cleanup.retry_at,excluded.retry_at);
    end loop;
  end if;
  if tg_op='DELETE' then return old; else return new; end if;
end $$;
create trigger creative_variant_cleanup_update after update on creative_variant_jobs
for each row execute function creative_variant_cleanup();
create trigger creative_variant_cleanup_delete before delete on creative_variant_jobs
for each row execute function creative_variant_cleanup();

create or replace function creative_storage_bytes(sid uuid) returns text
language sql stable security definer set search_path=pg_catalog,public as $$
  select case when creative_member_role(sid) is not null then
    ((select coalesce(sum(coalesce(f.bytes,f.reserved_bytes)),0)
      from creative_assets f join creative_artifacts a on a.id=f.artifact_id where a.space_id=sid)
      +(select coalesce(sum(q.bytes),0) from creative_asset_cleanup q where q.object_key like 'creative/'||sid::text||'/%'
        and not exists(select 1 from creative_assets f where f.object_key=q.object_key)
        and not exists(select 1 from creative_variant_jobs j where j.state in ('queued','working')
          and j.files @> jsonb_build_array(jsonb_build_object('objectKey',q.object_key))))
      +(select coalesce(sum(reserved_bytes),0) from creative_variant_jobs where space_id=sid and state in ('queued','working')))::text
    else null end
$$;
create function creative_draft_count(sid uuid) returns integer
language sql stable security definer set search_path=pg_catalog,public as $$
  select ((select count(*) from creative_artifacts where space_id=sid and owner_id=creative_current_member_id(sid))
    +(select count(*) from creative_variant_jobs where space_id=sid and member_id=creative_current_member_id(sid) and state in ('queued','working')))::int
$$;
revoke all on function creative_variant_owner(creative_variant_jobs),creative_draft_count(uuid) from public;
grant execute on function creative_variant_owner(creative_variant_jobs),creative_draft_count(uuid) to academy_app;
