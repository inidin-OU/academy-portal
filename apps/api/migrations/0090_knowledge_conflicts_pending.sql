alter table knowledge_conflicts add column if not exists similarity real not null default 0;
alter table knowledge_conflicts alter column similarity drop default;
alter table knowledge_conflicts alter column summary drop not null;
alter table knowledge_conflicts drop constraint if exists knowledge_conflicts_status_check;
alter table knowledge_conflicts add constraint knowledge_conflicts_status_check
  check (status in ('pending', 'none', 'open', 'resolved', 'dismissed'));
alter table knowledge_conflicts alter column status set default 'pending';
