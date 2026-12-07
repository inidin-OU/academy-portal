
with courses_with_decks as (
  select distinct c.id as course_id, c.tenant_id, gen_random_uuid() as event_id
  from courses c
  join course_modules m on m.course_id = c.id
  join learning_objects lo on lo.module_id = m.id
  where lo.type = 'presentation'
)
insert into outbox (id, tenant_id, type, topic, payload)
select event_id, tenant_id, 'course.updated', 'content.v1',
  jsonb_build_object(
    'specversion', '1.0',
    'id', event_id,
    'type', 'course.updated',
    'source', 'academy/api',
    'subject', 'courses/' || course_id,
    'time', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'datacontenttype', 'application/json',
    'tenantid', tenant_id,
    'data', jsonb_build_object('courseId', course_id)
  )
from courses_with_decks;
