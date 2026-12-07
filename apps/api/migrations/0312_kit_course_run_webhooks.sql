create function webhook_kit_course_runs() returns trigger language plpgsql as $$
declare
  tenant uuid;
  data jsonb;
  kind text;
  spent numeric;
begin
  if new.kind <> 'order' or not (new.state->'order' ? 'trainer') then return null; end if;
  select tenant_id into tenant from kit_topics where id = new.topic_id;
  if tenant is null then return null; end if;
  if coalesce(old.state->'order'->>'started', 'false') <> 'true' and new.state->'order'->>'started' = 'true' then
    kind := 'course_run.started';
  elsif new.status is distinct from old.status then
    kind := case new.status
      when 'done' then 'course_run.completed'
      when 'failed' then 'course_run.failed'
      when 'cancelled' then 'course_run.cancelled'
    end;
  end if;
  if kind is null then return null; end if;
  select coalesce(sum(cost_eur), 0) into spent from kit_jobs
  where id in (select (jsonb_array_elements_text(coalesce(new.state->'order'->'jobs', '[]'::jsonb)))::uuid);
  data := jsonb_build_object(
    'runId', new.id, 'title', new.state->'order'->>'title', 'status', new.status, 'stage', new.stage, 'waitReason', null,
    'courseId', new.course_id, 'costEur', spent, 'costCapEur', new.cost_cap_eur, 'hardCapEur', null);
  perform webhook_emit(tenant, kind, 'course-runs/' || new.id, data);
  return null;
end
$$;
create trigger webhook_kit_course_runs after update on kit_jobs for each row execute function webhook_kit_course_runs();
