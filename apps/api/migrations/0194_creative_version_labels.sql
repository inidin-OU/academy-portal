alter table creative_versions add column label text check (label is null or length(label) between 1 and 200);
grant update (label) on creative_versions to academy_app;
create policy creative_versions_label on creative_versions for update
  using (creative_version_owner(id)) with check (creative_version_owner(id));
