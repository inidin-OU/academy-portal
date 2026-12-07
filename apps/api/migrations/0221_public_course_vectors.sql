
create table public_course_vectors (
  course_id    uuid primary key references courses (id) on delete cascade,
  source_hash  text not null,
  embedding    real[] not null,
  updated_at   timestamptz not null default now()
);
