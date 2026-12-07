
alter table live_sessions
  add column price_cents integer check (price_cents is null or price_cents >= 50),
  add column currency text not null default 'eur' check (currency ~ '^[a-z]{3}$');

alter table orders
  alter column course_id drop not null,
  add column live_session_id uuid references live_sessions (id) on delete restrict,
  add constraint orders_one_item check ((course_id is null) <> (live_session_id is null));
create index orders_live_session_idx on orders (live_session_id) where live_session_id is not null;
