create table knowledge_chunks (
  id                  bigint generated always as identity primary key,
  tenant_id           uuid not null references tenants (id) on delete cascade,
  course_id           uuid not null references courses (id) on delete cascade,
  learning_object_id  uuid references learning_objects (id) on delete cascade,
  kind                text not null check (kind in ('course', 'reading', 'video', 'live_qa')),
  title               text not null,
  text                text not null,
  start_ms            int,
  end_ms              int,
  lang                regconfig not null default 'english',
  tsv                 tsvector generated always as (to_tsvector(lang, title || ' ' || text)) stored
);
create index knowledge_chunks_course_idx on knowledge_chunks (course_id);
create index knowledge_chunks_tsv_idx on knowledge_chunks using gin (tsv);

create table mentor_conversations (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  course_id   uuid references courses (id) on delete set null,
  title       text not null default 'New conversation',
  created_at  timestamptz not null default now()
);
create index mentor_conversations_user_idx on mentor_conversations (user_id, created_at desc);
create table mentor_messages (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references tenants (id) on delete cascade,
  conversation_id  uuid not null references mentor_conversations (id) on delete cascade,
  seq              int not null,
  role             text not null check (role in ('user', 'assistant')),
  text             text not null,
  citations        jsonb not null default '[]',
  sources          jsonb not null default '[]',
  grounded         boolean,
  api_content      jsonb not null,
  feedback         smallint check (feedback in (-1, 1)),
  created_at       timestamptz not null default now(),
  unique (conversation_id, seq)
);
create table ai_usage (
  id                  bigint generated always as identity primary key,
  tenant_id           uuid not null references tenants (id) on delete cascade,
  user_id             uuid references users (id) on delete set null,
  feature             text not null,
  provider            text not null,
  model               text not null,
  input_tokens        int not null default 0,
  output_tokens       int not null default 0,
  cache_read_tokens   int not null default 0,
  cache_write_tokens  int not null default 0,
  latency_ms          int not null default 0,
  stop_reason         text,
  created_at          timestamptz not null default now()
);
create index ai_usage_tenant_day_idx on ai_usage (tenant_id, created_at);

create table practice_sets (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  course_id   uuid not null references courses (id) on delete cascade,
  focus       text[] not null default '{}',
  questions   jsonb not null,  -- full QuizQuestion objects, answers included; never sent to the client as is
  created_at  timestamptz not null default now()
);

alter table live_questions
  add column ai_draft text,
  add column ai_draft_status text check (ai_draft_status in ('pending', 'approved', 'discarded'));

do $$
declare t text;
begin
  foreach t in array array['knowledge_chunks', 'mentor_conversations', 'mentor_messages', 'ai_usage', 'practice_sets'] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy tenant_isolation on %I
         using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)
         with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
    execute format('grant select, insert, update, delete on %I to academy_app', t);
  end loop;
end $$;

grant usage on sequence knowledge_chunks_id_seq, ai_usage_id_seq to academy_app;
