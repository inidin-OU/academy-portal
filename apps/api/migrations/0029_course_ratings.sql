
create table course_ratings (
  course_id   uuid not null references courses (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  tenant_id   uuid not null references tenants (id) on delete cascade,
  stars       int not null check (stars between 1 and 5),
  comment     text not null default '' check (length(comment) <= 2000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (course_id, user_id)
);
create index course_ratings_user_idx on course_ratings (tenant_id, user_id);
alter table course_ratings enable row level security;
create policy tenant_isolation on course_ratings
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
grant select, insert, update, delete on course_ratings to academy_app;

alter table courses add column rating_count int not null default 0;
alter table courses add column rating_sum int not null default 0;

create or replace function course_ratings_totals() returns trigger language plpgsql as $$
declare
  affected uuid := coalesce(new.course_id, old.course_id);
begin
  update courses set
    rating_count = (select count(*) from course_ratings where course_id = affected),
    rating_sum = (select coalesce(sum(stars), 0) from course_ratings where course_id = affected)
  where id = affected;
  return null;
end;
$$;
create trigger course_ratings_totals after insert or update or delete on course_ratings
  for each row execute function course_ratings_totals();
