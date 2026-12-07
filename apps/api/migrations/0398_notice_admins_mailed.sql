-- backup before: content_notices
alter table content_notices add column admins_mailed_at timestamptz;
alter table content_notices add column admins_mail_attempts int not null default 0;
update content_notices set admins_mailed_at = received_at;

-- <child-safety-to-platform>
update content_notices set handler = 'platform'
  where category = 'illegal_child_safety' and handler = 'organisation' and status = 'open';
-- </child-safety-to-platform>

create index content_notices_admins_mail_idx on content_notices (received_at)
  where admins_mailed_at is null and handler = 'organisation' and status = 'open';
