create table creative_perception_tests (
 id uuid primary key default gen_random_uuid(),
 version_id uuid not null references creative_versions(id) on delete cascade,
 owner_id uuid not null references creative_members(id) on delete cascade,
 title text not null check(length(title) between 1 and 200),
 questions jsonb not null check(jsonb_typeof(questions)='array' and jsonb_array_length(questions) between 1 and 10),
 closed boolean not null default false,
 revision integer not null default 1 check(revision>0),
 created_at timestamptz not null default now(),
 check(octet_length(questions::text)<=16384)
);
create index creative_perception_version on creative_perception_tests(version_id,created_at);
create table creative_perception_intents (
 test_id uuid primary key references creative_perception_tests(id) on delete cascade,
 intent text not null check(length(intent) between 1 and 5000)
);
create table creative_perception_responses (
 id uuid primary key default gen_random_uuid(),
 test_id uuid not null references creative_perception_tests(id) on delete cascade,
 author_id uuid not null references creative_members(id) on delete cascade,
 answers jsonb not null check(jsonb_typeof(answers)='array' and jsonb_array_length(answers) between 1 and 10),
 created_at timestamptz not null default now(),
 unique(test_id,author_id),
 check(octet_length(answers::text)<=100000)
);
create function creative_perception_owner(tid uuid) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
 select coalesce((select t.owner_id=creative_current_member_id(creative_version_space(t.version_id))
  and creative_version_access(t.version_id) from creative_perception_tests t where t.id=tid),false)
$$;
create function creative_perception_access(tid uuid,writing boolean default false) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
 select coalesce((select creative_version_access(t.version_id)
  and (not writing or creative_perception_owner(t.id) and creative_version_access(t.version_id,'comment'))
  from creative_perception_tests t where t.id=tid),false)
$$;
create function creative_perception_can_respond(tid uuid) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
 select coalesce((select not t.closed and not creative_perception_owner(t.id) and creative_version_access(t.version_id,'comment')
  and not exists(select 1 from creative_perception_responses r where r.test_id=t.id
   and r.author_id=creative_current_member_id(creative_version_space(t.version_id)))
  from creative_perception_tests t where t.id=tid),false)
$$;
create function creative_perception_intent_access(tid uuid) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
 select creative_perception_access(tid) and (creative_perception_owner(tid)
  or exists(select 1 from creative_perception_responses r join creative_perception_tests t on t.id=r.test_id
   where r.test_id=tid and r.author_id=creative_current_member_id(creative_version_space(t.version_id))))
$$;
create function creative_perception_capacity(tid uuid) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
 select creative_perception_access(tid) and (select count(*) from creative_perception_responses where test_id=tid)<200
$$;
revoke all on function creative_perception_capacity(uuid) from public;
grant execute on function creative_perception_capacity(uuid) to academy_app;
create function creative_perception_identity() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare q jsonb; seen uuid[]='{}'; qid uuid;
begin
 if tg_op='INSERT' then
  if not creative_version_owner(new.version_id) or new.owner_id is distinct from creative_current_member_id(creative_version_space(new.version_id)) then
   raise exception 'only the version author creates a perception test' using errcode='AC004';end if;
  for q in select value from jsonb_array_elements(new.questions) loop
   qid=(q->>'id')::uuid;
   if qid is null or qid=any(seen) or jsonb_typeof(q->'prompt') is distinct from 'string'
    or length(trim(q->>'prompt')) not between 1 and 500 or q->>'kind' not in ('text','scale') or q->>'kind' is null then
    raise exception 'invalid perception question' using errcode='AC004';end if;
   seen=array_append(seen,qid);
  end loop;
  return new;
 end if;
 if (to_jsonb(new)-'closed'-'revision')<>(to_jsonb(old)-'closed'-'revision') then
  raise exception 'perception questions are immutable' using errcode='AC004';end if;
 new.revision=old.revision+1;return new;
end $$;
create trigger creative_perception_identity before insert or update on creative_perception_tests
 for each row execute function creative_perception_identity();
create function creative_perception_response_identity() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare t creative_perception_tests; a jsonb; q jsonb; seen uuid[]='{}'; qid uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended(new.test_id::text,130));
 select * into t from creative_perception_tests where id=new.test_id;
 if not creative_perception_capacity(new.test_id) then raise exception 'perception response limit reached' using errcode='AC004';end if;
 if new.author_id is distinct from creative_current_member_id(creative_version_space(t.version_id))
  or not creative_perception_can_respond(new.test_id) or jsonb_array_length(new.answers)<>jsonb_array_length(t.questions) then
  raise exception 'invalid perception response' using errcode='AC004';end if;
 for a in select value from jsonb_array_elements(new.answers) loop
  qid=(a->>'questionId')::uuid;
  select value into q from jsonb_array_elements(t.questions) where value->>'id'=qid::text;
  if q is null or qid=any(seen) then raise exception 'unknown or duplicate question' using errcode='AC004';end if;
  if q->>'kind'='text' then
   if jsonb_typeof(a->'value') is distinct from 'string' or length(trim(a->>'value')) not between 1 and 5000 then
    raise exception 'invalid text response' using errcode='AC004';end if;
  else
   if jsonb_typeof(a->'value') is distinct from 'number' then raise exception 'invalid scale response' using errcode='AC004';end if;
   if (a->>'value')::numeric not between 1 and 5 or trunc((a->>'value')::numeric)<>(a->>'value')::numeric then
    raise exception 'invalid scale response' using errcode='AC004';end if;
  end if;
  seen=array_append(seen,qid);
 end loop;
 return new;
end $$;
create trigger creative_perception_response_identity before insert on creative_perception_responses
 for each row execute function creative_perception_response_identity();
alter table creative_perception_tests enable row level security;
alter table creative_perception_intents enable row level security;
alter table creative_perception_responses enable row level security;
grant select,insert,update on creative_perception_tests to academy_app;
grant select,insert on creative_perception_intents,creative_perception_responses to academy_app;
create policy creative_perception_tests_read on creative_perception_tests for select using(creative_version_access(version_id));
create policy creative_perception_tests_create on creative_perception_tests for insert with check(
 creative_version_owner(version_id) and creative_version_access(version_id,'comment')
 and owner_id=creative_current_member_id(creative_version_space(version_id)) and not closed and revision=1);
create policy creative_perception_tests_update on creative_perception_tests for update
 using(creative_perception_access(id,true)) with check(creative_perception_access(id,true));
create policy creative_perception_intents_read on creative_perception_intents for select using(creative_perception_intent_access(test_id));
create policy creative_perception_intents_create on creative_perception_intents for insert with check(creative_perception_access(test_id,true));
create policy creative_perception_responses_read on creative_perception_responses for select using(
 creative_perception_access(test_id) and (creative_perception_owner(test_id)
  or exists(select 1 from creative_perception_tests t where t.id=test_id
   and author_id=creative_current_member_id(creative_version_space(t.version_id)))));
create policy creative_perception_responses_create on creative_perception_responses for insert with check(
 exists(select 1 from creative_perception_tests t where t.id=test_id and not t.closed
  and creative_version_access(t.version_id,'comment') and not creative_perception_owner(t.id)
  and author_id=creative_current_member_id(creative_version_space(t.version_id)))
);
revoke all on function creative_perception_owner(uuid),creative_perception_access(uuid,boolean),
 creative_perception_can_respond(uuid),creative_perception_intent_access(uuid) from public;
grant execute on function creative_perception_owner(uuid),creative_perception_access(uuid,boolean),
 creative_perception_can_respond(uuid),creative_perception_intent_access(uuid) to academy_app;
