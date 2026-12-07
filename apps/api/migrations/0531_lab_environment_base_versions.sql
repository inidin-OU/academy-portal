-- deploy: expand (new columns with defaults and a widened check; the code before this release neither reads nor writes them)

alter table lab_environment_images add column if not exists bases uuid[] not null default '{}';

alter table lab_projects add column if not exists environment_pinned_at timestamptz;
update lab_projects set environment_pinned_at = now() where environment_pinned_at is null and environment_version_id is not null;
alter table lab_projects alter column environment_pinned_at set default now();

alter table notifications drop constraint if exists notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('submission_graded', 'lab_submission_graded', 'lab_environment_moved'));
