
alter table webhook_subscriptions
  add column format text not null default 'json' check (format in ('json', 'teams', 'slack')),
  add column locale text not null default 'en' check (locale in ('en', 'de', 'fr', 'es', 'it')),
  add column team_id uuid references teams (id) on delete cascade;
create or replace function webhook_emit(p_tenant uuid, p_type text, p_subject text, p_data jsonb, p_dedupe text default null)
returns void language plpgsql security definer set search_path = public as $$
declare ev uuid := gen_random_uuid();
begin
  if nullif(current_setting('app.tenant_id', true), '') is not null and p_tenant <> current_setting('app.tenant_id', true)::uuid then
    return;
  end if;
  insert into webhook_deliveries (tenant_id, subscription_id, event_id, event_type, dedupe_key, payload)
  select p_tenant, s.id, ev, p_type, coalesce(p_dedupe, ev::text),
    jsonb_build_object(
      'specversion', '1.0', 'id', ev, 'type', p_type, 'source', 'academy', 'subject', p_subject,
      'time', to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'datacontenttype', 'application/json', 'organisationid', p_tenant, 'data', p_data)
  from webhook_subscriptions s
  where s.tenant_id = p_tenant and s.active and p_type = any(s.events)
    and (s.team_id is null or p_data->>'teamId' is null or p_data->>'teamId' = s.team_id::text)
  on conflict (subscription_id, dedupe_key) do nothing;
end
$$;
create function webhook_requirements() returns trigger language plpgsql as $$
begin
  if (tg_op = 'INSERT' and new.archived_at is null) or (tg_op = 'UPDATE' and old.archived_at is not null and new.archived_at is null) then
    perform webhook_emit(new.tenant_id, 'requirement.created', 'training-requirements/' || new.id,
      jsonb_build_object('requirementId', new.id, 'teamId', new.team_id, 'courseId', new.course_id, 'kind', new.kind,
        'dueDays', new.due_days, 'recurMonths', new.recur_months,
        'people', (select count(*) from team_members m where m.team_id = new.team_id)));
  end if;
  return null;
end
$$;
create trigger webhook_requirements after insert or update of archived_at on training_requirements for each row execute function webhook_requirements();
