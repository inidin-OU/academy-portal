alter table course_sources
  add column access_known boolean not null default false,
  add column readers uuid[] not null default '{}',
  add column labels uuid[] not null default '{}',
  add column audience_all boolean not null default true,
  add column class_ids uuid[] not null default '{}';
create function refresh_course_source_access(p_course uuid) returns void language sql as $$
  update course_sources s set
    access_known = d.access_known,
    readers = coalesce((select array_agg(a.principal_id) from knowledge_document_access a where a.document_id = d.id and a.role = 'reader'), '{}'),
    labels = coalesce((select array_agg(a.principal_id) from knowledge_document_access a where a.document_id = d.id and a.role = 'label'), '{}'),
    audience_all = ks.audience_all,
    class_ids = coalesce((select array_agg(sc.class_id) from knowledge_source_classes sc where sc.source_id = ks.id), '{}')
  from knowledge_documents d join knowledge_sources ks on ks.id = d.source_id
  where d.id = s.document_id and (p_course is null or s.course_id = p_course)
$$;
create function course_knowledge_ok(p_course uuid, p_user uuid) returns boolean language sql stable as $$
  select not exists (
    select 1 from course_sources s
    where s.course_id = p_course and not (
      (s.audience_all or exists (select 1 from class_members cm where cm.user_id = p_user and cm.class_id = any(s.class_ids)))
      and (not s.access_known or (
        exists (
          select 1 from knowledge_principals pr
          where pr.id = any(s.readers)
            and (pr.kind = 'everyone' or exists (
              select 1 from knowledge_person_principals pp
              where pp.user_id = p_user and pp.kind = pr.kind and pp.system = pr.system and pp.external_id = pr.external_id)))
        and not exists (
          select 1 from knowledge_principals pr
          where pr.id = any(s.labels) and pr.access_relevant
            and not exists (
              select 1 from knowledge_person_principals pp
              where pp.user_id = p_user and pp.kind = pr.kind and pp.system = pr.system and pp.external_id = pr.external_id))
      ))
    )
  )
$$;
create function course_knowledge_open(p_course uuid) returns boolean language sql stable as $$
  select not exists (
    select 1 from course_sources s
    where s.course_id = p_course and (
      not s.audience_all
      or (s.access_known and not exists (select 1 from knowledge_principals pr where pr.id = any(s.readers) and pr.kind = 'everyone'))
      or exists (select 1 from knowledge_principals pr where pr.id = any(s.labels) and pr.access_relevant)
    )
  )
$$;
create or replace function course_access(p_course uuid, p_user uuid) returns boolean
language sql stable as $$
  select exists (
    select 1 from courses c
    where c.id = p_course and c.status = 'published' and (
      (c.access = 'organisation' and c.price_cents is null and exists (select 1 from users u where u.id = p_user and not u.external))
      or exists (select 1 from course_enrollments e where e.course_id = c.id and e.user_id = p_user and e.status = 'active')
      or exists (
        select 1 from course_class_assignments a join class_members m on m.class_id = a.class_id
        where a.course_id = c.id and m.user_id = p_user
      )
      or exists (
        select 1 from training_requirements r join team_members m on m.team_id = r.team_id
        where r.course_id = c.id and r.archived_at is null and m.user_id = p_user
      )
    )
  ) and course_knowledge_ok(p_course, p_user)
$$;

select refresh_course_source_access(null);
