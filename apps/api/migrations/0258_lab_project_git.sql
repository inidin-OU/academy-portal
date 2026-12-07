alter table lab_projects add column git_repo_id uuid references git_repos (id) on delete set null;
create index lab_projects_git_repo_idx on lab_projects (git_repo_id) where git_repo_id is not null;
