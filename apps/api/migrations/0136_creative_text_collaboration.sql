create table creative_text_states(
  artifact_id uuid primary key references creative_artifacts(id) on delete cascade,
  snapshot bytea not null check(octet_length(snapshot) between 2 and 8388608),
  updated_at timestamptz not null default now()
);
alter table creative_text_states enable row level security;
grant select,insert,update on creative_text_states to academy_app;
create policy creative_text_read on creative_text_states for select using(creative_artifact_access(artifact_id));
create policy creative_text_create on creative_text_states for insert with check(
  creative_artifact_access(artifact_id,true) and exists(select 1 from creative_artifacts a where a.id=artifact_id and a.kind='document'));
create policy creative_text_update on creative_text_states for update
  using(creative_artifact_access(artifact_id,true)) with check(creative_artifact_access(artifact_id,true));
create function creative_text_identity() returns trigger language plpgsql as $$
begin
  if new.artifact_id<>old.artifact_id then raise exception 'text identity is immutable' using errcode='AC004'; end if;
  new.updated_at=now();return new;
end $$;
create trigger creative_text_identity before update on creative_text_states for each row execute function creative_text_identity();
