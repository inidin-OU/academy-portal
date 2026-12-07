
create table course_flashcards (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references tenants (id) on delete cascade,
  course_id           uuid not null references courses (id) on delete cascade,
  learning_object_id  uuid not null references learning_objects (id) on delete cascade,
  claim_id            uuid references commons_claims (id) on delete set null,
  number              integer,
  position            integer not null,
  front               text not null check (length(front) between 1 and 300),
  back                text not null check (length(back) between 1 and 600),
  created_at          timestamptz not null default now()
);
create index course_flashcards_course_idx on course_flashcards (course_id, learning_object_id, position);
alter table course_flashcards enable row level security;
create policy tenant_isolation on course_flashcards
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select on course_flashcards to academy_app;

create table course_lesson_ratings (
  learning_object_id  uuid not null references learning_objects (id) on delete cascade,
  rated_by            uuid not null,
  clarity             smallint not null check (clarity between 1 and 5),
  level               smallint not null check (level between 1 and 5),
  examples            smallint not null check (examples between 1 and 5),
  structure           smallint not null check (structure between 1 and 5),
  note                text not null default '' check (length(note) <= 2000),
  updated_at          timestamptz not null default now(),
  primary key (learning_object_id, rated_by)
);
