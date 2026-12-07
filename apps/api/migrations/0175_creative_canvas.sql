alter table creative_artifacts drop constraint creative_artifacts_kind_check;
alter table creative_artifacts add constraint creative_artifacts_kind_check
  check (kind in ('document', 'file', 'link', 'whiteboard', 'mermaid', 'protocol', 'canvas'));
create table creative_version_embeds (
  version_id uuid not null references creative_versions (id) on delete cascade,
  artifact_id uuid not null,
  embed_version_id uuid references creative_versions (id) on delete set null,
  primary key (version_id, artifact_id)
);
alter table creative_version_embeds enable row level security;
grant select, insert on creative_version_embeds to academy_app;
create policy creative_version_embeds_read on creative_version_embeds for select using (creative_version_access(version_id));
create policy creative_version_embeds_create on creative_version_embeds for insert with check (
  creative_version_owner(version_id) and (embed_version_id is null or creative_version_access(embed_version_id)));
drop policy creative_text_create on creative_text_states;
create policy creative_text_create on creative_text_states for insert with check(
  creative_artifact_access(artifact_id,true) and exists(select 1 from creative_artifacts a where a.id=artifact_id and a.kind in ('document','canvas')));
