alter table kit_jobs drop constraint kit_jobs_kind_check;
alter table kit_jobs add constraint kit_jobs_kind_check check (kind in ('write', 'check', 'plan', 'path'));
alter table kit_jobs drop constraint kit_jobs_block_check;
alter table kit_jobs add constraint kit_jobs_block_check check ((kind in ('plan', 'path')) = (block_id is null));
alter table kit_milestones add column lesson jsonb;
alter table kit_projects add column path jsonb;
