
alter table commons_claims
  add column text_en text,
  add column normalized_en text;
create index commons_claims_normalized_en_idx on commons_claims (normalized_en) where normalized_en is not null;
update commons_claims set text_en = text, normalized_en = normalized where language = 'en';

create table commons_terms (
  id          uuid primary key default gen_random_uuid(),
  domain      text not null,
  language    text not null,
  term        text not null,
  rendering   text not null,
  kind        text not null check (kind in ('original', 'official', 'introduced', 'product')),
  fixed       boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index commons_terms_key on commons_terms (domain, language, lower(term));
