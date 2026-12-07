
alter table badges add column training_record_id uuid references training_records (id) on delete cascade;
alter table badges drop constraint if exists badges_user_id_course_id_key;
create unique index badges_course_idx on badges (user_id, course_id) where training_record_id is null;
create unique index badges_round_idx on badges (training_record_id) where training_record_id is not null;
