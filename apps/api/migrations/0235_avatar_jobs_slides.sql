alter table avatar_jobs drop constraint avatar_jobs_kind_check;
alter table avatar_jobs add constraint avatar_jobs_kind_check check (kind in ('video', 'template', 'agent', 'translation', 'dubbing', 'slides'));
