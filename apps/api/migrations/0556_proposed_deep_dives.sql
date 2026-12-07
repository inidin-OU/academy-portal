-- deploy: expand (ADR 0552)
alter table course_branch_points add column proposed boolean not null default false;
