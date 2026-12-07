create function webhook_course_runs() returns trigger language plpgsql as $$
declare
  data jsonb;
  kind text;
begin
  if new.tenant_id is null or not new.team or new.kind <> 'course' then return null; end if;
  if old.started_at is null and new.started_at is not null then
    kind := 'course_run.started';
  elsif new.status is distinct from old.status then
    kind := case new.status
      when 'waiting' then 'course_run.awaiting_approval'
      when 'done' then 'course_run.completed'
      when 'failed' then 'course_run.failed'
      when 'cancelled' then 'course_run.cancelled'
    end;
  end if;
  if kind is null then return null; end if;
  data := jsonb_build_object(
    'runId', new.id, 'title', new.title, 'status', new.status, 'stage', new.stage,
    'waitReason', case when new.status = 'waiting' then coalesce(new.state->>'waitReason', 'objectives') end,
    'courseId', new.course_id, 'costEur', new.cost_eur, 'costCapEur', new.cost_cap_eur, 'hardCapEur', new.cost_hard_cap_eur);
  perform webhook_emit(new.tenant_id, kind, 'course-runs/' || new.id, data);
  return null;
end
$$;
create trigger webhook_course_runs after update on generation_runs for each row execute function webhook_course_runs();
