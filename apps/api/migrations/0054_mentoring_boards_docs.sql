
alter table whiteboards add column mentoring_workspace_id uuid references mentoring_workspaces (id) on delete cascade;
alter table diagrams add column mentoring_workspace_id uuid references mentoring_workspaces (id) on delete cascade;
alter table collab_docs
  add column mentoring_workspace_id uuid references mentoring_workspaces (id) on delete cascade,
  alter column hub_id drop not null,
  add constraint collab_docs_owner check ((hub_id is null) <> (mentoring_workspace_id is null));

create index whiteboards_mentoring_idx on whiteboards (mentoring_workspace_id) where mentoring_workspace_id is not null;
create index diagrams_mentoring_idx on diagrams (mentoring_workspace_id) where mentoring_workspace_id is not null;
create index collab_docs_mentoring_idx on collab_docs (mentoring_workspace_id) where mentoring_workspace_id is not null;

do $$
declare t text;
begin
  foreach t in array array['whiteboards', 'diagrams', 'collab_docs'] loop
    execute format(
      'create policy mentoring_member on %I as restrictive
         using (mentoring_workspace_id is null or mentoring_can_see(mentoring_workspace_id))
         with check (mentoring_workspace_id is null or mentoring_can_see(mentoring_workspace_id))',
      t);
  end loop;
end $$;
create policy mentoring_member on collab_updates as restrictive
  using (exists (select 1 from collab_docs d where d.id = collab_updates.doc_id))
  with check (exists (select 1 from collab_docs d where d.id = collab_updates.doc_id));
