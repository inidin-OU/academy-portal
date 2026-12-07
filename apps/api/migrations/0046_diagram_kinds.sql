
alter table diagrams drop constraint diagrams_type_check;
alter table diagrams add constraint diagrams_type_check
  check (type in ('mindmap', 'flow', 'org', 'concept', 'kanban', 'fishbone', 'timeline', 'funnel', 'matrix', 'venn', 'onion', 'tags'));
