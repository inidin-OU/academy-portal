alter table lab_projects add column course_id uuid references courses (id) on delete set null;
create index lab_projects_course_idx on lab_projects (course_id) where course_id is not null;
alter table lab_project_milestones add column minutes int check (minutes between 1 and 6000);
alter table classes add column lab_hours_per_learner numeric(6, 1) check (lab_hours_per_learner > 0 and lab_hours_per_learner <= 1000);
alter table lab_execs add column remote_only boolean not null default false;
update pricing_plans set quotas = quotas - 'labHours';
delete from organisation_usage_alerts where metric = 'labHours';
