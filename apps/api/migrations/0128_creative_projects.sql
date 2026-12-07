create function creative_reviewer_available(mid uuid) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
 select exists(select 1 from creative_members m join creative_spaces s on s.id=m.space_id
  where m.id=mid and m.status='active' and m.role in ('owner','trainer')
   and creative_member_role(s.id) in ('owner','trainer','student','viewer')
   and case when s.scope='platform' then exists(select 1 from accounts a where a.id=m.account_id and a.tenant_id is null
     and not exists(select 1 from platform_admins p where p.account_id=a.id)
     and (m.role<>'trainer' or exists(select 1 from creative_trainers ct where ct.account_id=a.id)))
    else exists(select 1 from users u where u.id=m.user_id and u.tenant_id=s.tenant_id
      and u.erased_at is null and u.suspended_at is null and u.account_id is not null
      and not exists(select 1 from platform_admins p where p.account_id=u.account_id)
      and (m.role<>'trainer' or 'trainer'=any(u.roles) and not u.external)) end
   and (m.source='manual' or exists(select 1 from creative_class_links l join classes c on c.id=l.class_id
     join class_members cm on cm.class_id=c.id and cm.user_id=m.user_id join users u on u.id=m.user_id and not u.external
     where l.space_id=m.space_id and l.class_id=m.source_class_id and c.archived_at is null and (m.role<>'trainer' or cm.role='teacher')))
 )
$$;
revoke all on function creative_reviewer_available(uuid) from public;
grant execute on function creative_reviewer_available(uuid) to academy_app;

create table creative_projects (
 id uuid primary key default gen_random_uuid(),
 space_id uuid not null references creative_spaces(id) on delete cascade,
 title text not null check(length(title) between 1 and 200),
 briefing text not null default '' check(length(briefing)<=20000),
 due_at timestamptz,archived boolean not null default false,revision integer not null default 1 check(revision>0),
 created_at timestamptz not null default now()
);
create index creative_projects_space on creative_projects(space_id,created_at);
create function creative_project_access(pid uuid,writing boolean default false) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
 select coalesce((select creative_member_role(p.space_id) in ('owner','trainer','student','viewer')
   and (not writing or creative_manages_space(p.space_id) and s.status='active')
 from creative_projects p join creative_spaces s on s.id=p.space_id where p.id=pid),false)
$$;
create function creative_project_identity() returns trigger language plpgsql as $$
begin
 if new.id<>old.id or new.space_id<>old.space_id or new.created_at<>old.created_at then
   raise exception 'project identity is immutable' using errcode='AC004';end if;
 new.revision=old.revision+1;return new;
end $$;
create trigger creative_project_identity before update on creative_projects for each row execute function creative_project_identity();
alter table creative_projects enable row level security;
grant select,insert,update on creative_projects to academy_app;
create policy creative_projects_read on creative_projects for select using(creative_member_role(space_id) in ('owner','trainer','student','viewer'));
create policy creative_projects_create on creative_projects for insert with check(creative_manages_space(space_id) and revision=1 and not archived
 and exists(select 1 from creative_spaces s where s.id=space_id and s.status='active'));
create policy creative_projects_update on creative_projects for update using(creative_project_access(id,true)) with check(creative_project_access(id,true));

create table creative_tasks (
 id uuid primary key default gen_random_uuid(),
 project_id uuid not null references creative_projects(id) on delete cascade,
 title text not null check(length(title) between 1 and 200),
 description text not null default '' check(length(description)<=10000),
 reviewer_id uuid references creative_members(id) on delete set null,
 due_at timestamptz,closed boolean not null default false,revision integer not null default 1 check(revision>0),
 created_at timestamptz not null default now()
);
create index creative_tasks_project on creative_tasks(project_id,created_at);
create function creative_task_identity() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if tg_op='UPDATE' then
   if new.reviewer_id is null and old.reviewer_id is not null and not exists(select 1 from creative_members where id=old.reviewer_id)
     and (to_jsonb(new)-'reviewer_id')=(to_jsonb(old)-'reviewer_id') then return new;end if;
   if new.id<>old.id or new.project_id<>old.project_id or new.created_at<>old.created_at then
     raise exception 'task identity is immutable' using errcode='AC004';end if;
   new.revision=old.revision+1;
 end if;
 if not exists(select 1 from creative_projects p join creative_members m on m.space_id=p.space_id
   where p.id=new.project_id and m.id=new.reviewer_id and creative_reviewer_available(m.id)) then
   raise exception 'reviewer must manage this room' using errcode='AC004';end if;
 return new;
end $$;
create trigger creative_task_identity before insert or update on creative_tasks for each row execute function creative_task_identity();
alter table creative_tasks enable row level security;
grant select,insert,update on creative_tasks to academy_app;
create policy creative_tasks_read on creative_tasks for select using(creative_project_access(project_id));
create policy creative_tasks_create on creative_tasks for insert with check(creative_project_access(project_id,true) and revision=1 and not closed
 and exists(select 1 from creative_projects p where p.id=project_id and not p.archived));
create policy creative_tasks_update on creative_tasks for update using(creative_project_access(project_id,true))
 with check(creative_project_access(project_id,true) and exists(select 1 from creative_projects p where p.id=project_id and not p.archived));

create table creative_submissions (
 id uuid primary key default gen_random_uuid(),
 task_id uuid not null references creative_tasks(id) on delete cascade,
 author_id uuid not null references creative_members(id) on delete cascade,
 reviewer_id uuid references creative_members(id) on delete set null,
 version_id uuid references creative_versions(id) on delete set null,
 request_id uuid not null,
 reflection text not null default '' check(length(reflection)<=10000),
 status text not null default 'submitted' check(status in ('submitted','accepted','revise','withdrawn')),
 feedback text not null default '' check(length(feedback)<=10000),
 revision integer not null default 1 check(revision>0),
 submitted_at timestamptz not null default now(),
 due_at_submission timestamptz,
 unique(task_id,author_id,request_id)
);
create index creative_submissions_task on creative_submissions(task_id,submitted_at);
create function creative_submission_space(tid uuid) returns uuid
language sql stable security definer set search_path=pg_catalog,public as $$
 select p.space_id from creative_tasks t join creative_projects p on p.id=t.project_id
 where t.id=tid and creative_project_access(p.id)
$$;
create function creative_submission_access(s creative_submissions,writing boolean default false) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
 select coalesce(creative_member_role(creative_submission_space(s.task_id)) in ('owner','trainer','student','viewer')
   and (s.author_id=creative_current_member_id(creative_submission_space(s.task_id))
     or s.reviewer_id=creative_current_member_id(creative_submission_space(s.task_id)))
   and (not writing or exists(select 1 from creative_spaces sp where sp.id=creative_submission_space(s.task_id) and sp.status='active')
     and creative_member_role(creative_submission_space(s.task_id)) in ('owner','trainer','student')),false)
$$;
create function creative_submission_identity() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare sid uuid; target creative_tasks; actor uuid;
begin
 sid=creative_submission_space(new.task_id);actor=creative_current_member_id(sid);
 if tg_op='INSERT' then
   select * into target from creative_tasks where id=new.task_id;
   if target.closed or not exists(select 1 from creative_projects p where p.id=target.project_id and not p.archived)
     or new.author_id is distinct from actor or new.reviewer_id is distinct from target.reviewer_id
     or not creative_reviewer_available(new.reviewer_id)
     or new.version_id is null or not creative_version_owner(new.version_id)
     or creative_version_space(new.version_id) is distinct from sid then
     raise exception 'invalid submission' using errcode='AC004';end if;
   new.submitted_at=now();new.due_at_submission=target.due_at;return new;
 end if;
 if new.version_id is null and old.version_id is not null and not exists(select 1 from creative_versions where id=old.version_id)
   and (to_jsonb(new)-'version_id')=(to_jsonb(old)-'version_id') then return new;end if;
 if new.reviewer_id is null and old.reviewer_id is not null and not exists(select 1 from creative_members where id=old.reviewer_id)
   and (to_jsonb(new)-'reviewer_id')=(to_jsonb(old)-'reviewer_id') then return new;end if;
 if (to_jsonb(new)-'status'-'feedback'-'revision')<>(to_jsonb(old)-'status'-'feedback'-'revision') then
   raise exception 'submission content is immutable' using errcode='AC004';end if;
 if new.status='withdrawn' then
   if old.author_id is distinct from actor or new.feedback<>old.feedback then raise exception 'only the author withdraws' using errcode='AC004';end if;
 elsif new.status in ('accepted','revise') then
   if old.status='withdrawn' or old.reviewer_id is distinct from actor
     or creative_member_role(sid) not in ('owner','trainer') or not creative_version_access(old.version_id,'comment')
     or not exists(select 1 from creative_tasks t join creative_projects p on p.id=t.project_id where t.id=new.task_id and not p.archived)
     or length(new.feedback)=0 then raise exception 'only the assigned reviewer reviews' using errcode='AC004';end if;
 else raise exception 'invalid submission transition' using errcode='AC004';end if;
 new.revision=old.revision+1;return new;
end $$;
create trigger creative_submission_identity before insert or update on creative_submissions
 for each row execute function creative_submission_identity();
alter table creative_submissions enable row level security;
grant select,insert,update on creative_submissions to academy_app;
create policy creative_submissions_read on creative_submissions for select using(creative_submission_access(creative_submissions));
create policy creative_submissions_create on creative_submissions for insert with check(
 creative_member_role(creative_submission_space(task_id)) in ('owner','trainer','student')
 and author_id=creative_current_member_id(creative_submission_space(task_id)) and status='submitted' and feedback='' and revision=1
 and exists(select 1 from creative_spaces s where s.id=creative_submission_space(task_id) and s.status='active')
);
create policy creative_submissions_update on creative_submissions for update
 using(creative_submission_access(creative_submissions,true)) with check(creative_submission_access(creative_submissions,true));
revoke all on function creative_project_access(uuid,boolean),creative_submission_space(uuid),creative_submission_access(creative_submissions,boolean) from public;
grant execute on function creative_project_access(uuid,boolean),creative_submission_space(uuid),creative_submission_access(creative_submissions,boolean) to academy_app;
