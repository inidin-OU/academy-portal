
alter table course_files            add column ai_generated boolean not null default false;
alter table live_session_files      add column ai_generated boolean not null default false;
alter table mentoring_files         add column ai_generated boolean not null default false;
alter table diagram_files           add column ai_generated boolean not null default false;
alter table community_files         add column ai_generated boolean not null default false;
alter table creative_assets         add column ai_generated boolean not null default false;
alter table assignment_submissions  add column file_ai_generated boolean not null default false;
