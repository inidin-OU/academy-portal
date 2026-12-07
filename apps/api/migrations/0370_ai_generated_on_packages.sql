
alter table scorm_packages    add column ai_generated boolean not null default false;
alter table learning_packages add column ai_generated boolean not null default false;
