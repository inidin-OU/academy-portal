
update generation_runs
set state = state
  || jsonb_build_object('researchedAt', to_char(finished_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
  || case when coalesce((state->>'capped')::boolean, false) then '{"researchPartial": true}'::jsonb else '{}'::jsonb end
where status = 'done'
  and finished_at is not null
  and not (state ? 'researchedAt')
  and (
    state->'research'->>'mode' in ('web', 'update')
    or (not (state ? 'research') and jsonb_typeof(state->'urls') = 'array' and jsonb_array_length(state->'urls') > 0)
  );
