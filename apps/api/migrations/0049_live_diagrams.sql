
alter table live_session_materials drop constraint live_session_materials_kind_check;
alter table live_session_materials add constraint live_session_materials_kind_check
  check (kind in ('presentation', 'video', 'whiteboard', 'diagram', 'item'));
