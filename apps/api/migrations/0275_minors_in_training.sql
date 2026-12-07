alter table tenants
  add column minors_enabled_at timestamptz,
  add column minors_enabled_by uuid,
  add column minors_contact text check (length(minors_contact) <= 200),
  add column minor_assessment_at timestamptz,
  add column minor_assessment_by uuid;
alter table users add column keep_speaking_recordings_set_at timestamptz;
create view user_age_groups as
select u.id as user_id, u.tenant_id,
  (select g.key from age_groups g where g.key in (s.self_group, s.org_group) order by g.sort limit 1) as age_group,
  (select g.minor from age_groups g where g.key in (s.self_group, s.org_group) order by g.sort limit 1) as minor
from users u
left join account_age_status s on s.account_id = u.account_id or (u.account_id is null and s.user_id = u.id);
