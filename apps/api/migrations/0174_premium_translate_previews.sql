
create table platform_plans (
  account_id  uuid primary key references accounts (id) on delete cascade,
  plan        text not null default 'premium' check (plan in ('premium')),
  until       date,
  note        text not null default '' check (length(note) <= 500),
  set_by      uuid references accounts (id) on delete set null,
  set_at      timestamptz not null default now()
);
create table platform_deepl (
  id          boolean primary key default true check (id),
  api_key     bytea not null,
  updated_by  uuid references accounts (id) on delete set null,
  updated_at  timestamptz not null default now()
);
alter table community_org_settings add column translate boolean not null default true;
create table community_translations (
  post_id     uuid not null references community_posts (id) on delete cascade,
  lang        text not null check (lang ~ '^[A-Z]{2}(-[A-Z]{2})?$'),
  body        text not null,
  doc         jsonb,
  created_at  timestamptz not null default now(),
  primary key (post_id, lang)
);
create function community_post_edited() returns trigger language plpgsql as $$
begin
  if new.body is distinct from old.body or new.doc is distinct from old.doc then
    delete from community_translations where post_id = new.id;
  end if;
  return null;
end $$;
create trigger community_post_edited after update of body, doc on community_posts for each row execute function community_post_edited();
create table community_link_previews (
  url         text primary key check (length(url) <= 2000),
  ok          boolean not null,
  title       text,
  description text,
  site        text,
  fetched_at  timestamptz not null default now()
);
