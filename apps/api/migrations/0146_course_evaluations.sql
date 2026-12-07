create table evaluation_forms (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  created_by uuid references users(id) on delete set null
);
create table evaluation_form_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  form_id uuid not null references evaluation_forms(id) on delete cascade,
  version integer not null check (version > 0),
  title text not null,
  questions jsonb not null check (jsonb_typeof(questions) = 'array'),
  unique(form_id, version)
);
create table evaluation_campaigns (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  form_version_id uuid not null references evaluation_form_versions(id),
  course_id uuid references courses(id) on delete cascade,
  session_id uuid references live_sessions(id) on delete cascade,
  min_responses integer not null check (min_responses between 5 and 100),
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  check ((course_id is null) <> (session_id is null))
);
create table evaluation_invitations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  campaign_id uuid not null references evaluation_campaigns(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  submitted boolean not null default false,
  unique(campaign_id, user_id)
);
create table evaluation_responses (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  campaign_id uuid not null references evaluation_campaigns(id) on delete cascade,
  answers jsonb not null check (jsonb_typeof(answers) = 'object')
);
create index evaluation_invitations_user on evaluation_invitations(tenant_id, user_id);
create index evaluation_responses_campaign on evaluation_responses(campaign_id);
create index evaluation_campaigns_course on evaluation_campaigns(course_id) where closed_at is null;
create index evaluation_campaigns_session on evaluation_campaigns(session_id) where closed_at is null;

do $$ declare t text; begin
  foreach t in array array['evaluation_forms','evaluation_form_versions','evaluation_campaigns','evaluation_invitations','evaluation_responses'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
  end loop;
end $$;
grant select, insert on evaluation_forms, evaluation_form_versions, evaluation_responses to academy_app;
grant select, insert, update on evaluation_campaigns to academy_app;
grant select, insert, update, delete on evaluation_invitations to academy_app;
create function invite_course_evaluation() returns trigger language plpgsql as $$
declare cid uuid; campaign record;
begin
  if new.status <> 'completed' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'completed' then return new; end if;
  select m.course_id into cid from learning_objects lo join course_modules m on m.id = lo.module_id where lo.id = new.learning_object_id;
  if course_completed_at(cid, new.user_id) is null then return new; end if;
  for campaign in select e.id from evaluation_campaigns e join courses c on c.id = e.course_id
    where e.course_id = cid and e.tenant_id = new.tenant_id and e.closed_at is null and c.status = 'published'
    order by e.id for share of e
  loop
    insert into evaluation_invitations(tenant_id, campaign_id, user_id)
      select new.tenant_id, campaign.id, new.user_id from users u
      where u.id = new.user_id and u.erased_at is null and u.suspended_at is null
      on conflict do nothing;
  end loop;
  return new;
end $$;
create trigger invite_course_evaluation after insert or update on lo_progress for each row execute function invite_course_evaluation();

create function invite_session_evaluation() returns trigger language plpgsql as $$
declare campaign record;
begin
  if new.status <> 'present' then return new; end if;
  for campaign in select e.id from evaluation_campaigns e
    where e.session_id = new.session_id and e.tenant_id = new.tenant_id and e.closed_at is null
    order by e.id for share
  loop
    insert into evaluation_invitations(tenant_id, campaign_id, user_id)
      select new.tenant_id, campaign.id, new.user_id from users u
      where u.id = new.user_id and u.erased_at is null and u.suspended_at is null
      on conflict do nothing;
  end loop;
  return new;
end $$;
create trigger invite_session_evaluation after insert or update on live_attendance_marks for each row execute function invite_session_evaluation();
