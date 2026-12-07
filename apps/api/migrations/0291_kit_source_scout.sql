
alter table kit_jobs drop constraint kit_jobs_kind_check;
alter table kit_jobs add constraint kit_jobs_kind_check check (kind in ('write', 'check', 'plan', 'path', 'verify', 'scout'));
alter table kit_jobs drop constraint kit_jobs_block_check;
alter table kit_jobs add constraint kit_jobs_block_check check ((kind in ('plan', 'path', 'verify', 'scout')) = (block_id is null));

alter table kit_topics add column scouted_at timestamptz;
