
alter table learning_objects drop constraint learning_objects_type_check;
alter table learning_objects add constraint learning_objects_type_check
  check (type in ('video', 'reading', 'quiz', 'lab', 'scorm', 'live_recording', 'presentation', 'whiteboard', 'diagram'));
create index learning_objects_diagram_idx on learning_objects ((content ->> 'diagramId')) where type = 'diagram';
