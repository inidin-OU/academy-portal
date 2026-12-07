
alter table lab_runs drop constraint if exists lab_runs_language_check;
alter table lab_runs add constraint lab_runs_language_check check (language in ('python', 'javascript', 'go', 'java', 'powershell'));
alter table collab_docs drop constraint if exists collab_docs_language_check;
alter table collab_docs add constraint collab_docs_language_check check (language in ('python', 'javascript', 'go', 'java', 'powershell'));

alter table lab_runs add column stdin text check (length(stdin) <= 100000);
