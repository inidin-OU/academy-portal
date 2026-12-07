-- backup before: generation_runs generation_run_stages run_claims run_passages run_claim_evidence run_claim_votes course_source_uses commons_topics commons_source_questions commons_source_suggestions org_facts course_facts

do $$
declare
  open_runs int;
begin
  select count(*) into open_runs from generation_runs where status in ('queued', 'running');
  if open_runs > 0 then
    raise exception 'old course factory: % run(s) still queued or running; let them end, then deploy again (ADR 0253)', open_runs;
  end if;
end
$$;
update course_orders o set status = 'paid'
where o.status = 'started' and o.kit_job_id is null and o.run_id is not null
  and not exists (select 1 from generation_runs r where r.id = o.run_id and r.status = 'done');

drop trigger if exists webhook_course_runs on generation_runs;
drop function if exists webhook_course_runs();

alter table course_orders drop column run_id;
alter table search_usage drop column run_id;
alter table course_flashcards drop column fact_id;

drop table run_claim_votes;
drop table run_claim_evidence;
drop table run_claims;
drop table run_passages;
drop table course_source_uses;
drop table course_facts;
drop table org_facts;
drop table generation_run_stages;
drop table generation_runs;
drop table commons_topics;
drop table commons_source_questions;
drop table commons_source_suggestions;
