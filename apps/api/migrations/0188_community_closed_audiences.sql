with orgs as (
  select distinct ac.tenant_id from community_topics t
  join community_areas ar on ar.id = t.area_id and ar.kind = 'general'
  join accounts ac on ac.id = t.author_id
  where ac.tenant_id is not null
), made as (
  insert into community_areas (kind, tenant_id, title, description, archived, position)
  select 'organisation', tenant_id, 'Aus dem öffentlichen Austausch',
    'Themen, die Konten eurer Organisation früher im öffentlichen Austausch eröffnet haben. Nur eure Administration sieht sie.', true, 999
  from orgs
  returning id, tenant_id
), moved as (
  update community_topics t set area_id = made.id
  from accounts ac, community_areas ar, made
  where ac.id = t.author_id and ar.id = t.area_id and ar.kind = 'general' and made.tenant_id = ac.tenant_id
  returning t.id, t.area_id
)
update community_files f set area_id = moved.area_id
from community_posts p, moved
where p.topic_id = moved.id and f.post_id = p.id;
update community_posts p set hidden = true
from community_topics t, community_areas ar, accounts ac
where t.id = p.topic_id and ar.id = t.area_id and ar.kind = 'general'
  and ac.id = p.author_id and ac.tenant_id is not null and not p.hidden;
alter table community_org_settings drop column hide_general;
