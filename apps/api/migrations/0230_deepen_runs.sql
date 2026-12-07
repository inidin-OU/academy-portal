
alter table generation_runs drop constraint generation_runs_kind_check;
alter table generation_runs add constraint generation_runs_kind_check check (kind in ('prefill', 'course', 'revise', 'deepen'));
