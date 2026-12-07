create schema if not exists platform;
do $$
declare
  tables text[] := array['support_tickets', 'support_ticket_messages', 'support_ticket_events', 'support_ticket_files',
    'support_ticket_mail_tokens', 'support_canned_replies'];
  moving oid[];
  t text;
  c record;
begin
  select coalesce(array_agg(to_regclass('public.' || x)), '{}') into moving from unnest(tables) x where to_regclass('public.' || x) is not null;
  for c in select conname, conrelid::regclass as tab from pg_constraint
    where contype = 'f' and ((conrelid = any (moving)) <> (confrelid = any (moving))) loop
    execute format('alter table %s drop constraint %I', c.tab, c.conname);
  end loop;
  foreach t in array tables loop
    continue when to_regclass('public.' || t) is null;
    execute format('alter table public.%I disable row level security', t);
    execute format('alter table public.%I set schema platform', t);
  end loop;
end $$;
create table platform.ticket_mail_outbox (
  id          bigint generated always as identity primary key,
  ticket_id   uuid not null,
  kind        text not null check (kind in ('ticket_new', 'ticket_reply', 'ticket_update')),
  news        text check (news in ('reply', 'complaint', 'status')),
  actor_name  text check (length(actor_name) <= 200),
  created_at  timestamptz not null default now(),
  attempts    integer not null default 0,
  sent_at     timestamptz,
  error       text check (length(error) <= 500)
);
create index ticket_mail_outbox_pending_idx on platform.ticket_mail_outbox (created_at) where sent_at is null;

create function platform.ticket_uuid(v jsonb, k text) returns uuid language plpgsql immutable set search_path = pg_catalog as $$
begin
  return nullif(v ->> k, '')::uuid;
end $$;
create function platform.ticket_access(v jsonb, p_ticket uuid) returns jsonb language plpgsql stable set search_path = pg_catalog, platform as $$
declare
  t record;
  reporter boolean;
  org boolean;
begin
  select * into t from support_tickets where id = p_ticket;
  if not found then return null; end if;
  reporter := (platform.ticket_uuid(v, 'accountId') is not null and t.reporter_account_id = platform.ticket_uuid(v, 'accountId'))
    or (platform.ticket_uuid(v, 'userId') is not null and t.reporter_user_id = platform.ticket_uuid(v, 'userId'));
  org := coalesce((v ->> 'orgAdmin')::boolean, false) and platform.ticket_uuid(v, 'tenantId') is not null
    and t.tenant_id = platform.ticket_uuid(v, 'tenantId') and (t.queue = 'organisation' or t.escalated_at is not null);
  if not reporter and not org then return null; end if;
  return jsonb_build_object(
    'reporter', reporter,
    'handler', case when org and t.queue = 'organisation' then 'organisation' end,
    'readOnly', not reporter and not (org and t.queue = 'organisation'),
    'canEscalate', org and t.queue = 'organisation',
    'canRate', reporter and t.status in ('resolved', 'closed') and t.merged_into is null);
end $$;
create function platform.ticket_json(p_ticket uuid) returns jsonb language plpgsql stable set search_path = pg_catalog, platform as $$
declare
  r jsonb;
begin
  select jsonb_build_object(
    'id', t.id, 'number', t.number, 'tenantId', t.tenant_id, 'reporterAccountId', t.reporter_account_id,
    'reporterUserId', t.reporter_user_id, 'queue', t.queue, 'escalated', t.escalated_at is not null, 'subject', t.subject,
    'category', t.category, 'priority', t.priority, 'status', t.status, 'assigneeAccountId', t.assignee_account_id,
    'context', t.context, 'createdAt', t.created_at, 'updatedAt', t.updated_at, 'firstResponseAt', t.first_response_at,
    'resolvedAt', t.resolved_at, 'rating', t.rating, 'ratingComment', t.rating_comment,
    'mergedInto', case when m.id is not null then jsonb_build_object('id', m.id, 'number', m.number) end)
  into r
  from support_tickets t left join support_tickets m on m.id = t.merged_into where t.id = p_ticket;
  return r;
end $$;
create function platform.ticket_seen(v jsonb, p_ticket uuid) returns jsonb language plpgsql stable set search_path = pg_catalog, platform as $$
declare
  a jsonb := platform.ticket_access(v, p_ticket);
begin
  if a is null then raise exception using errcode = 'TK404', message = 'no such ticket'; end if;
  return a;
end $$;

create function platform.ticket_event(p_ticket uuid, v jsonb, p_kind text, p_value text) returns void language plpgsql set search_path = pg_catalog, platform as $$
begin
  insert into support_ticket_events (ticket_id, actor_account_id, actor_user_id, kind, value)
  values (p_ticket, platform.ticket_uuid(v, 'accountId'), platform.ticket_uuid(v, 'userId'), p_kind, p_value);
end $$;

create function platform.ticket_mail(p_ticket uuid, p_kind text, p_news text, p_actor text) returns void language plpgsql set search_path = pg_catalog, platform as $$
begin
  insert into ticket_mail_outbox (ticket_id, kind, news, actor_name) values (p_ticket, p_kind, p_news, left(p_actor, 200));
  perform pg_notify('ticket_mail', p_ticket::text);
end $$;
create function platform.ticket_open(v jsonb, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, platform as $$
declare
  complaint boolean := p ->> 'category' = 'complaint';
  q text;
  prio text := coalesce(p ->> 'priority', 'normal');
  tid uuid;
  mid uuid;
  num bigint;
begin
  if platform.ticket_uuid(v, 'accountId') is null and platform.ticket_uuid(v, 'userId') is null then
    raise exception using errcode = 'TK400', message = 'a ticket needs who opens it';
  end if;
  if p ->> 'category' in ('report', 'server', 'privacy') then
    raise exception using errcode = 'TK400', message = 'that category is not picked by hand';
  end if;
  q := case when not complaint and platform.ticket_uuid(v, 'tenantId') is not null and not coalesce((v ->> 'orgAdmin')::boolean, false)
              and not coalesce((v ->> 'platformLearner')::boolean, false) then 'organisation' else 'platform' end;
  if complaint and prio = 'normal' then prio := 'high'; end if;
  insert into support_tickets (tenant_id, reporter_account_id, reporter_user_id, queue, subject, category, priority, context)
  values (platform.ticket_uuid(v, 'tenantId'), platform.ticket_uuid(v, 'accountId'), platform.ticket_uuid(v, 'userId'), q,
    left(p ->> 'subject', 200), p ->> 'category', prio, coalesce(p -> 'context', '{}'))
  returning id, number into tid, num;
  insert into support_ticket_messages (ticket_id, author_account_id, author_user_id, side, body)
  values (tid, platform.ticket_uuid(v, 'accountId'), platform.ticket_uuid(v, 'userId'), 'reporter', p ->> 'body') returning id into mid;
  perform platform.ticket_event(tid, v, 'opened', q);
  perform platform.ticket_mail(tid, 'ticket_new', null, v ->> 'name');
  if complaint then perform platform.ticket_mail(tid, 'ticket_update', 'complaint', null); end if;
  return jsonb_build_object('id', tid, 'number', num, 'messageId', mid);
end $$;
create function platform.ticket_file(p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, platform as $$
declare
  v jsonb := jsonb_build_object('accountId', p ->> 'reporterAccountId', 'userId', p ->> 'reporterUserId');
  tid uuid;
  mid uuid;
  num bigint;
begin
  insert into support_tickets (tenant_id, reporter_account_id, reporter_user_id, queue, subject, category, priority, context)
  values (platform.ticket_uuid(p, 'tenantId'), platform.ticket_uuid(p, 'reporterAccountId'), platform.ticket_uuid(p, 'reporterUserId'),
    p ->> 'queue', left(p ->> 'subject', 200), p ->> 'category', coalesce(p ->> 'priority', 'normal'), coalesce(p -> 'context', '{}'))
  returning id, number into tid, num;
  insert into support_ticket_messages (ticket_id, author_account_id, author_user_id, side, body)
  values (tid, platform.ticket_uuid(v, 'accountId'), platform.ticket_uuid(v, 'userId'), 'reporter', p ->> 'body') returning id into mid;
  perform platform.ticket_event(tid, v, 'opened', p ->> 'queue');
  perform platform.ticket_mail(tid, 'ticket_new', null, p ->> 'reporterName');
  return jsonb_build_object('id', tid, 'number', num, 'messageId', mid);
exception when check_violation or not_null_violation or invalid_text_representation then
  raise exception using errcode = 'TK400', message = sqlerrm;
end $$;
create function platform.ticket_note(p_ticket uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, platform as $$
declare
  mid uuid;
  v jsonb := jsonb_build_object('accountId', p ->> 'authorAccountId', 'userId', p ->> 'authorUserId');
  closing boolean := coalesce((p ->> 'close')::boolean, false);
  changed boolean := false;
begin
  perform 1 from support_tickets where id = p_ticket;
  if not found then raise exception using errcode = 'TK404', message = 'no such ticket'; end if;
  insert into support_ticket_messages (ticket_id, author_account_id, author_user_id, side, body)
  values (p_ticket, platform.ticket_uuid(v, 'accountId'), platform.ticket_uuid(v, 'userId'), 'reporter', p ->> 'body') returning id into mid;
  update support_tickets set updated_at = now() where id = p_ticket;
  if closing then
    update support_tickets set status = 'closed', resolved_at = coalesce(resolved_at, now())
    where id = p_ticket and status not in ('resolved', 'closed');
    changed := found;
    if changed then perform platform.ticket_event(p_ticket, v, 'status', 'closed'); end if;
  end if;
  return jsonb_build_object('messageId', mid, 'closed', changed);
end $$;
create function platform.tickets_for(v jsonb, p_scope text, p_status text) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, platform as $$
declare
  r jsonb;
begin
  if p_scope = 'organisation' and not (coalesce((v ->> 'orgAdmin')::boolean, false) and platform.ticket_uuid(v, 'tenantId') is not null) then
    raise exception using errcode = 'TK403', message = 'only the organisation''s administrators handle its tickets';
  end if;
  if p_scope not in ('mine', 'organisation') then
    raise exception using errcode = 'TK403', message = 'the platform''s team handles its tickets in the admin console';
  end if;
  select coalesce(jsonb_agg(platform.ticket_json(x.id) order by x.rank, x.updated_at desc), '[]') into r from (
    select t.id, t.updated_at, case t.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end as rank
    from support_tickets t
    where (case when p_scope = 'mine'
             then (t.reporter_account_id = platform.ticket_uuid(v, 'accountId') or t.reporter_user_id = platform.ticket_uuid(v, 'userId'))
             else t.tenant_id = platform.ticket_uuid(v, 'tenantId') and (t.queue = 'organisation' or t.escalated_at is not null) end)
      and (case when p_status = 'all' then true when p_status = 'active' then t.status not in ('resolved', 'closed') else t.status = p_status end)
    order by 3, t.updated_at desc limit 500) x;
  return r;
end $$;
create function platform.ticket_view(v jsonb, p_ticket uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, platform as $$
declare
  a jsonb := platform.ticket_seen(v, p_ticket);
  org boolean := (a ->> 'handler') is not null or not (a ->> 'reporter')::boolean;
  msgs jsonb;
  evs jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id, 'side', m.side, 'authorAccountId', m.author_account_id, 'authorUserId', m.author_user_id, 'body', m.body,
      'internal', m.internal, 'createdAt', m.created_at,
      'files', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'filename', f.filename, 'contentType', f.content_type,
                 'sizeBytes', f.size_bytes) order by f.created_at), '[]') from support_ticket_files f where f.message_id = m.id))
      order by m.created_at, m.id), '[]')
  into msgs
  from support_ticket_messages m
  where m.ticket_id = p_ticket and (not m.internal or (org and m.side = 'organisation'));
  select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'value', e.value, 'actorAccountId', e.actor_account_id,
      'actorUserId', e.actor_user_id, 'at', e.created_at) order by e.id), '[]')
  into evs from support_ticket_events e where e.ticket_id = p_ticket;
  return platform.ticket_json(p_ticket) || jsonb_build_object('access', a, 'messages', msgs, 'events', evs);
end $$;
create function platform.ticket_reply(v jsonb, p_ticket uuid, p_body text, p_internal boolean) returns jsonb language plpgsql security definer set search_path = pg_catalog, platform as $$
declare
  a jsonb := platform.ticket_seen(v, p_ticket);
  handler text := a ->> 'handler';
  side text;
  t record;
  mid uuid;
  next text;
begin
  if (a ->> 'readOnly')::boolean then raise exception using errcode = 'TK403', message = 'you can read this ticket but not answer it'; end if;
  side := case when handler is not null and (not (a ->> 'reporter')::boolean or p_internal) then handler else 'reporter' end;
  if p_internal and side = 'reporter' then raise exception using errcode = 'TK403', message = 'only those who handle the ticket write notes'; end if;
  select * into t from support_tickets where id = p_ticket for update;
  if side = 'reporter' and t.status = 'closed' then raise exception using errcode = 'TK409', message = 'the ticket is closed: open a new one', hint = 'ticket_closed'; end if;
  insert into support_ticket_messages (ticket_id, author_account_id, author_user_id, side, body, internal)
  values (p_ticket, platform.ticket_uuid(v, 'accountId'), platform.ticket_uuid(v, 'userId'), side, left(p_body, 20000), coalesce(p_internal, false))
  returning id into mid;
  next := case when side = 'reporter' and t.status in ('waiting', 'resolved') then 'open'
               when side <> 'reporter' and not p_internal and t.status = 'new' then 'open' end;
  update support_tickets set updated_at = now(), status = coalesce(next, status),
    first_response_at = case when side <> 'reporter' and not p_internal then coalesce(first_response_at, now()) else first_response_at end,
    resolved_at = case when next = 'open' then null else resolved_at end
  where id = p_ticket;
  if next is not null then perform platform.ticket_event(p_ticket, v, 'status', next); end if;
  if not p_internal then
    if side = 'reporter' then perform platform.ticket_mail(p_ticket, 'ticket_reply', null, v ->> 'name');
    else perform platform.ticket_mail(p_ticket, 'ticket_update', 'reply', null); end if;
  end if;
  return jsonb_build_object('messageId', mid, 'side', side);
end $$;
create function platform.ticket_change(v jsonb, p_ticket uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, platform as $$
declare
  a jsonb := platform.ticket_seen(v, p_ticket);
  handler boolean := (a ->> 'handler') is not null;
  t record;
  st text;
  pr text;
  assign boolean := false;
  who uuid;
begin
  select * into t from support_tickets where id = p_ticket for update;
  if not handler then
    if not (a ->> 'reporter')::boolean or p ? 'priority' or p ? 'assigneeAccountId' or coalesce(p ->> 'status', 'closed') <> 'closed' then
      raise exception using errcode = 'TK403', message = 'only those who handle the ticket change it; you can close it';
    end if;
  end if;
  st := case when p ->> 'status' is not null and p ->> 'status' <> t.status then p ->> 'status' end;
  pr := case when p ->> 'priority' is not null and p ->> 'priority' <> t.priority then p ->> 'priority' end;
  if p ? 'assigneeAccountId' then
    who := platform.ticket_uuid(p, 'assigneeAccountId');
    assign := who is distinct from t.assignee_account_id;
  end if;
  if st is null and pr is null and not assign then return jsonb_build_object('changed', false); end if;
  update support_tickets set updated_at = now(), status = coalesce(st, status), priority = coalesce(pr, priority),
    assignee_account_id = case when assign then who else assignee_account_id end,
    resolved_at = case when st is null then resolved_at when st in ('resolved', 'closed') then coalesce(resolved_at, now()) else null end
  where id = p_ticket;
  if st is not null then perform platform.ticket_event(p_ticket, v, 'status', st); end if;
  if pr is not null then perform platform.ticket_event(p_ticket, v, 'priority', pr); end if;
  if assign then perform platform.ticket_event(p_ticket, v, 'assigned', who::text); end if;
  if st is not null and handler then perform platform.ticket_mail(p_ticket, 'ticket_update', 'status', null); end if;
  return jsonb_build_object('changed', true, 'status', st, 'priority', pr, 'assigned', assign);
exception when check_violation then
  raise exception using errcode = 'TK400', message = sqlerrm;
end $$;
create function platform.ticket_escalate(v jsonb, p_ticket uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog, platform as $$
declare
  a jsonb := platform.ticket_seen(v, p_ticket);
begin
  if not (a ->> 'canEscalate')::boolean then raise exception using errcode = 'TK403', message = 'only the organisation''s administrators hand their ticket on'; end if;
  update support_tickets set queue = 'platform', escalated_at = now(), status = 'new', assignee_account_id = null, updated_at = now() where id = p_ticket;
  perform platform.ticket_event(p_ticket, v, 'escalated', null);
  perform platform.ticket_mail(p_ticket, 'ticket_new', null, v ->> 'name');
  return jsonb_build_object('escalated', true);
end $$;
create function platform.ticket_rate(v jsonb, p_ticket uuid, p_rating integer, p_comment text) returns jsonb language plpgsql security definer set search_path = pg_catalog, platform as $$
declare
  a jsonb := platform.ticket_seen(v, p_ticket);
begin
  if not (a ->> 'canRate')::boolean then raise exception using errcode = 'TK403', message = 'the reporter rates a solved ticket'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception using errcode = 'TK400', message = 'a rating is 1 to 5'; end if;
  update support_tickets set rating = p_rating, rating_comment = nullif(left(p_comment, 2000), ''), rated_at = now(), updated_at = now() where id = p_ticket;
  perform platform.ticket_event(p_ticket, v, 'rated', p_rating::text);
  return jsonb_build_object('rated', true);
end $$;
create function platform.ticket_merge(v jsonb, p_ticket uuid, p_into bigint) returns jsonb language plpgsql security definer set search_path = pg_catalog, platform as $$
declare
  a jsonb := platform.ticket_seen(v, p_ticket);
  b jsonb;
  src record;
  dst record;
begin
  if (a ->> 'handler') is null then raise exception using errcode = 'TK403', message = 'only those who handle the ticket merge it'; end if;
  select * into dst from support_tickets where number = p_into;
  if not found then raise exception using errcode = 'TK404', message = 'no such ticket to merge into'; end if;
  b := platform.ticket_access(v, dst.id);
  select * into src from support_tickets where id = p_ticket for update;
  if b is null or b ->> 'handler' is distinct from a ->> 'handler' or dst.id = src.id then
    raise exception using errcode = 'TK409', message = 'that ticket isn''t one you handle the same way';
  end if;
  if src.merged_into is not null or dst.merged_into is not null then raise exception using errcode = 'TK409', message = 'one of them is merged already'; end if;
  if src.reporter_account_id is distinct from dst.reporter_account_id or src.reporter_user_id is distinct from dst.reporter_user_id then
    raise exception using errcode = 'TK409', message = 'only tickets of the same person are merged';
  end if;
  update support_ticket_messages set ticket_id = dst.id where ticket_id = src.id;
  update support_ticket_files set ticket_id = dst.id where ticket_id = src.id;
  update support_tickets set merged_into = dst.id, status = 'closed', resolved_at = coalesce(resolved_at, now()), updated_at = now() where id = src.id;
  update support_tickets set first_response_at = coalesce(first_response_at, src.first_response_at), updated_at = now() where id = dst.id;
  perform platform.ticket_event(src.id, v, 'merged', dst.number::text);
  perform platform.ticket_event(dst.id, v, 'merged', src.number::text);
  return jsonb_build_object('into', dst.id, 'number', dst.number);
end $$;
create function platform.ticket_file_add(v jsonb, p_ticket uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, platform as $$
declare
  a jsonb := platform.ticket_seen(v, p_ticket);
begin
  if (a ->> 'readOnly')::boolean then raise exception using errcode = 'TK403', message = 'you can read this ticket but not add to it'; end if;
  perform 1 from support_ticket_messages m where m.id = platform.ticket_uuid(p, 'messageId') and m.ticket_id = p_ticket
    and ((platform.ticket_uuid(v, 'accountId') is not null and m.author_account_id = platform.ticket_uuid(v, 'accountId'))
      or (platform.ticket_uuid(v, 'userId') is not null and m.author_user_id = platform.ticket_uuid(v, 'userId')));
  if not found then raise exception using errcode = 'TK403', message = 'files go only with your own message'; end if;
  if (select count(*) from support_ticket_files where message_id = platform.ticket_uuid(p, 'messageId')) >= 10 then
    raise exception using errcode = 'TK409', message = 'at most 10 files per message';
  end if;
  insert into support_ticket_files (id, ticket_id, message_id, filename, content_type, size_bytes, storage_key)
  values (platform.ticket_uuid(p, 'id'), p_ticket, platform.ticket_uuid(p, 'messageId'), left(p ->> 'filename', 255),
    left(p ->> 'contentType', 255), (p ->> 'sizeBytes')::bigint, p ->> 'storageKey');
  return jsonb_build_object('id', p ->> 'id');
end $$;
create function platform.ticket_file_get(v jsonb, p_ticket uuid, p_file uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, platform as $$
declare
  a jsonb := platform.ticket_seen(v, p_ticket);
  org boolean := (a ->> 'handler') is not null or not (a ->> 'reporter')::boolean;
  r jsonb;
begin
  select jsonb_build_object('filename', f.filename, 'contentType', f.content_type, 'sizeBytes', f.size_bytes, 'storageKey', f.storage_key)
  into r from support_ticket_files f join support_ticket_messages m on m.id = f.message_id
  where f.id = p_file and f.ticket_id = p_ticket and (not m.internal or (org and m.side = 'organisation'));
  if r is null then raise exception using errcode = 'TK404', message = 'no such file'; end if;
  return r;
end $$;
create function platform.ticket_file_locate(p_file uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, platform as $$
declare
  r jsonb;
begin
  select jsonb_build_object('ticketId', ticket_id, 'filename', filename, 'contentType', content_type, 'sizeBytes', size_bytes, 'storageKey', storage_key)
  into r from support_ticket_files where id = p_file;
  return r;
end $$;
create function platform.ticket_canned(v jsonb, p_action text, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, platform as $$
declare
  tenant uuid := platform.ticket_uuid(v, 'tenantId');
  r jsonb;
begin
  if tenant is null or not coalesce((v ->> 'orgAdmin')::boolean, false) then
    raise exception using errcode = 'TK403', message = 'only the organisation''s administrators keep its canned answers';
  end if;
  if p_action = 'list' then
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'body', body) order by title), '[]') into r
    from support_canned_replies where tenant_id = tenant;
  elsif p_action = 'add' then
    insert into support_canned_replies (tenant_id, title, body, created_by)
    values (tenant, left(p ->> 'title', 120), left(p ->> 'body', 20000), platform.ticket_uuid(v, 'accountId'))
    returning jsonb_build_object('id', id, 'title', title, 'body', body) into r;
  elsif p_action = 'delete' then
    delete from support_canned_replies where id = platform.ticket_uuid(p, 'id') and tenant_id = tenant;
    if not found then raise exception using errcode = 'TK404', message = 'no such canned answer'; end if;
    r := jsonb_build_object('deleted', true);
  else
    raise exception using errcode = 'TK400', message = 'unknown action';
  end if;
  return r;
end $$;
create function platform.ticket_instruction(p_tenant uuid, p_number bigint) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, platform as $$
declare
  r jsonb;
begin
  select jsonb_build_object('id', id, 'reporterUserId', reporter_user_id, 'reporterAccountId', reporter_account_id, 'category', category, 'status', status)
  into r from support_tickets where number = p_number and queue = 'platform' and tenant_id = p_tenant;
  return r;
end $$;
create function platform.ticket_refs(p_ids uuid[]) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, platform as $$
declare
  r jsonb;
begin
  select coalesce(jsonb_object_agg(id, jsonb_build_object('number', number, 'status', status, 'reporterUserId', reporter_user_id,
    'category', category, 'context', context)), '{}') into r
  from support_tickets where id = any (p_ids);
  return r;
end $$;
create function platform.ticket_open_report(p_user uuid, p_message text) returns uuid language plpgsql stable security definer set search_path = pg_catalog, platform as $$
begin
  return (select id from support_tickets where reporter_user_id = p_user and category = 'report' and context ->> 'messageId' = p_message
    and status not in ('resolved', 'closed') and merged_into is null order by created_at desc limit 1);
end $$;
create function platform.tickets_erase_account(p_account uuid) returns uuid[] language plpgsql security definer set search_path = pg_catalog, platform as $$
declare
  with_files uuid[];
begin
  select coalesce(array_agg(distinct f.ticket_id), '{}') into with_files
  from support_ticket_files f join support_tickets t on t.id = f.ticket_id where t.reporter_account_id = p_account;
  delete from support_tickets where reporter_account_id = p_account;
  delete from support_ticket_mail_tokens where account_id = p_account;
  return with_files;
end $$;
create function platform.tickets_erase_membership(p_user uuid) returns void language plpgsql security definer set search_path = pg_catalog, platform as $$
begin
  delete from support_ticket_mail_tokens where user_id = p_user;
end $$;
create function platform.tickets_erase_tenant(p_tenant uuid) returns uuid[] language plpgsql security definer set search_path = pg_catalog, platform as $$
declare
  with_files uuid[];
begin
  select coalesce(array_agg(distinct f.ticket_id), '{}') into with_files
  from support_ticket_files f join support_tickets t on t.id = f.ticket_id where t.tenant_id = p_tenant;
  delete from support_tickets where tenant_id = p_tenant;
  delete from support_canned_replies where tenant_id = p_tenant;
  return with_files;
end $$;
create function platform.tickets_sweep(p_months integer, p_batch integer) returns jsonb language plpgsql security definer set search_path = pg_catalog, platform as $$
declare
  ids uuid[];
  with_files uuid[];
begin
  select coalesce(array_agg(id), '{}') into ids from (
    select id from support_tickets where queue = 'platform' and status in ('resolved', 'closed')
      and greatest(coalesce(resolved_at, updated_at), updated_at) < now() - make_interval(months => greatest(p_months, 36))
    order by updated_at limit least(greatest(p_batch, 1), 1000)) x;
  select coalesce(array_agg(distinct ticket_id), '{}') into with_files from support_ticket_files where ticket_id = any (ids);
  delete from support_tickets where id = any (ids);
  return jsonb_build_object('deleted', cardinality(ids), 'withFiles', to_jsonb(with_files));
end $$;
create function platform.ticket_reply_by_mail(p_token text, p_from text, p_body text) returns jsonb language plpgsql security definer set search_path = pg_catalog, platform as $$
declare
  k record;
  t record;
  v jsonb;
begin
  select * into k from support_ticket_mail_tokens where token = p_token;
  if not found then return jsonb_build_object('refused', 'unknown'); end if;
  if k.side = 'platform' then return jsonb_build_object('refused', 'platform'); end if;
  if lower(p_from) <> k.email then return jsonb_build_object('refused', 'sender'); end if;
  select * into t from support_tickets where id = k.ticket_id;
  if not found then return jsonb_build_object('refused', 'unknown'); end if;
  if t.resolved_at is not null and t.status in ('resolved', 'closed') and t.resolved_at < now() - interval '30 days' then
    return jsonb_build_object('refused', 'old');
  end if;
  v := jsonb_build_object('accountId', k.account_id, 'userId', k.user_id, 'tenantId', t.tenant_id,
    'orgAdmin', k.side = 'organisation', 'platformLearner', false, 'name', null);
  if platform.ticket_access(v, t.id) is null then return jsonb_build_object('refused', 'access'); end if;
  return platform.ticket_reply(v, t.id, p_body, false);
exception when sqlstate 'TK403' or sqlstate 'TK409' then
  return jsonb_build_object('refused', sqlerrm);
end $$;
create function platform.ticket_mail_token_person(p_token text) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, platform as $$
declare
  r jsonb;
begin
  select jsonb_build_object('side', side, 'userId', user_id, 'accountId', account_id) into r from support_ticket_mail_tokens where token = p_token;
  return r;
end $$;
create function platform.tickets_sweep_forecast(p_months integer) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, platform as $$
declare
  period interval := make_interval(months => greatest(p_months, 36));
  r jsonb;
begin
  select jsonb_build_object(
    'dueNow', count(*) filter (where greatest(coalesce(resolved_at, updated_at), updated_at) < now() - period),
    'within30Days', count(*) filter (where greatest(coalesce(resolved_at, updated_at), updated_at) < now() + interval '30 days' - period),
    'nextAt', min(greatest(coalesce(resolved_at, updated_at), updated_at)) + period)
  into r from support_tickets where queue = 'platform' and status in ('resolved', 'closed');
  return r;
end $$;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'platform'::regnamespace and p.proname like 'ticket%' loop
    execute format('revoke all on function %s from public', f.sig);
  end loop;
end $$;
