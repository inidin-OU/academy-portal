alter table kit_topics add column lab_environment_id uuid references lab_environments (id) on delete set null;
alter table kit_compositions add column lab_environment_version_id uuid references lab_environment_versions (id);
create index kit_compositions_lab_environment_version on kit_compositions (lab_environment_version_id) where lab_environment_version_id is not null;
