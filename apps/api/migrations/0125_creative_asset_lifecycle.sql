create table creative_asset_cleanup(
  object_key text primary key,
  bytes integer not null,
  attempts integer not null default 0,
  retry_at timestamptz not null default now()
);
create function creative_storage_bytes(sid uuid) returns text
language sql stable security definer set search_path=pg_catalog,public as $$
  select case when creative_member_role(sid) is not null then
    ((select coalesce(sum(coalesce(f.bytes,f.reserved_bytes)),0)
      from creative_assets f join creative_artifacts a on a.id=f.artifact_id where a.space_id=sid)
      + (select coalesce(sum(bytes),0) from creative_asset_cleanup where object_key like 'creative/'||sid::text||'/%'))::text
    else null end
$$;
revoke all on function creative_storage_bytes(uuid) from public;
grant execute on function creative_storage_bytes(uuid) to academy_app;
create function creative_queue_asset_cleanup() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  insert into creative_asset_cleanup(object_key,bytes) values(old.object_key,coalesce(old.bytes,old.reserved_bytes)) on conflict do nothing;
  return old;
end $$;
create trigger creative_asset_cleanup before delete on creative_assets
for each row execute function creative_queue_asset_cleanup();
create function creative_erase_member_content() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  delete from creative_artifacts a where a.owner_id=old.id and a.visibility='private'
    and not exists(select 1 from creative_artifact_shares s where s.artifact_id=a.id);
  return old;
end $$;
create trigger creative_erase_member_content before delete on creative_members
for each row execute function creative_erase_member_content();
create function creative_erase_identity() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if tg_table_name='users' then
    if tg_op='UPDATE' and (new.erased_at is null or old.erased_at is not null) then return new; end if;
    delete from creative_spaces s where s.kind='personal'
      and exists(select 1 from creative_members m where m.space_id=s.id and m.user_id=old.id and m.role='owner');
    delete from creative_members where user_id=old.id;
    delete from creative_events where actor_id=old.id;
  else
    delete from creative_spaces s where s.kind='personal'
      and exists(select 1 from creative_members m where m.space_id=s.id and m.account_id=old.id and m.role='owner');
    delete from creative_members where account_id=old.id;
    delete from creative_events where actor_id=old.id;
  end if;
  if tg_op='DELETE' then return old; else return new; end if;
end $$;
create trigger creative_user_erasure before update of erased_at or delete on users
for each row execute function creative_erase_identity();
create trigger creative_account_erasure before delete on accounts
for each row execute function creative_erase_identity();
