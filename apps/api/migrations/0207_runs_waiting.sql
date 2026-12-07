
alter table generation_runs drop constraint generation_runs_status_check;
alter table generation_runs add constraint generation_runs_status_check check (status in ('queued', 'running', 'waiting', 'done', 'failed', 'cancelled'));
