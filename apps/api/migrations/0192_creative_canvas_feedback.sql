create or replace function creative_feedback_identity() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if tg_op='INSERT' then
    if new.author_id is distinct from creative_current_member_id(creative_version_space(new.version_id)) then
      raise exception 'invalid feedback author' using errcode='AC004'; end if;
    if new.anchor is not null and new.anchor->>'kind'='scene' then
      if not exists(select 1 from creative_versions v where v.id=new.version_id and v.kind='whiteboard')
        or jsonb_typeof(new.anchor->'x') is distinct from 'number' or jsonb_typeof(new.anchor->'y') is distinct from 'number'
        or jsonb_typeof(new.anchor->'width') is distinct from 'number' or jsonb_typeof(new.anchor->'height') is distinct from 'number'
        or abs((new.anchor->>'x')::numeric)>10000000 or abs((new.anchor->>'y')::numeric)>10000000
        or (new.anchor->>'width')::numeric<=0 or (new.anchor->>'height')::numeric<=0
        or (new.anchor->>'width')::numeric>1000000 or (new.anchor->>'height')::numeric>1000000
      then raise exception 'invalid feedback anchor' using errcode='AC004'; end if;
    elsif new.anchor is not null and not exists(select 1 from creative_versions v,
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
create function creative_board_part(whole jsonb, part jsonb) returns boolean
language sql immutable set search_path=pg_catalog,public as $$
  select jsonb_typeof(part->'elements')='array' and jsonb_array_length(part->'elements')>0
    and (part-'elements'-'files')=(whole-'elements'-'files')
    and not exists(select 1 from jsonb_array_elements(part->'elements') as p(v)
      left join jsonb_array_elements(whole->'elements') as w(v) on w.v->>'id'=p.v->>'id'
      where w.v is null or w.v<>p.v)
    and not exists(select 1 from jsonb_each(coalesce(part->'files','{}'::jsonb)) f
      where (whole->'files'->f.key) is distinct from f.value)
$$;
grant execute on function creative_board_part(jsonb,jsonb) to academy_app;
drop policy creative_versions_create on creative_versions;
create policy creative_versions_create on creative_versions for insert with check(
  creative_artifact_access(artifact_id,true) and exists(select 1 from creative_artifacts a where a.id=artifact_id
    and created_by=creative_current_member_id(a.space_id) and a.revision=creative_versions.revision and a.kind=creative_versions.kind
    and (a.title=creative_versions.title and a.content=creative_versions.content
      or a.kind='whiteboard' and creative_board_part(a.content,creative_versions.content)))
);
