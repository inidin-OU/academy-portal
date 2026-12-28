-- deploy: expand (new nullable columns and a column with a default; the code before this release reads none of them)
alter table courses add column if not exists design_id text
  check (design_id is null or length(design_id) between 1 and 64);
alter table courses add column if not exists design jsonb;
alter table tenants add column if not exists course_design text
  check (course_design is null or length(course_design) between 1 and 64);
alter table tenants add column if not exists course_design_locked boolean not null default false;
grant update (course_design, course_design_locked) on tenants to academy_app;

comment on column courses.design_id is 'The design the course chose; null: the organisation''s default (ADR 0590).';
comment on column courses.design is 'The copy of the chosen design the course shows (ADR 0590).';
comment on column tenants.course_design is 'The organisation''s default design for courses; null: the Academy''s (ADR 0590).';
comment on column tenants.course_design_locked is 'Every course uses the organisation''s default design (ADR 0590).';
