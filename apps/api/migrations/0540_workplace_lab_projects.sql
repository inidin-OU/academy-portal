-- deploy: expand (widened checks: the code before this release never writes 'workplace')

alter table lab_projects drop constraint if exists lab_projects_language_check;
alter table lab_projects add constraint lab_projects_language_check
  check (language in ('web', 'python', 'javascript', 'go', 'java', 'powershell', 'php', 'cobol', 'workplace'));
alter table lab_class_tasks drop constraint if exists lab_class_tasks_language_check;
alter table lab_class_tasks add constraint lab_class_tasks_language_check
  check (language in ('web', 'python', 'javascript', 'go', 'java', 'powershell', 'php', 'cobol', 'workplace'));
