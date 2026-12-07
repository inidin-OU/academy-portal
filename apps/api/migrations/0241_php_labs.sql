
alter table lab_runs drop constraint if exists lab_runs_language_check;
alter table lab_runs add constraint lab_runs_language_check check (language in ('python', 'javascript', 'go', 'java', 'powershell', 'php'));
alter table collab_docs drop constraint if exists collab_docs_language_check;
alter table collab_docs add constraint collab_docs_language_check check (language in ('python', 'javascript', 'go', 'java', 'powershell', 'php'));
alter table lab_class_tasks drop constraint if exists lab_class_tasks_language_check;
alter table lab_class_tasks add constraint lab_class_tasks_language_check check (language in ('web', 'python', 'javascript', 'go', 'java', 'powershell', 'php'));
alter table lab_projects drop constraint if exists lab_projects_language_check;
alter table lab_projects add constraint lab_projects_language_check check (language in ('web', 'python', 'javascript', 'go', 'java', 'powershell', 'php'));
alter table lab_runs add column http jsonb check (http is null or jsonb_typeof(http) = 'array');
