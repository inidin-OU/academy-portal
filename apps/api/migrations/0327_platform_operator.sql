
create table platform_operator (
  id                   boolean primary key default true check (id),
  operation_mode       text not null default 'single' check (operation_mode in ('saas', 'single')),
  product_name         text not null default 'Academy' check (length(product_name) between 1 and 80),
  description          text check (length(description) <= 300),
  company_name         text check (length(company_name) <= 200),
  address              text check (length(address) <= 500),
  registration_number  text check (length(registration_number) <= 80),
  vat_number           text check (length(vat_number) <= 80),
  representative       text check (length(representative) <= 200),
  email                text check (length(email) <= 200),
  phone                text check (length(phone) <= 80),
  privacy_contact      text check (length(privacy_contact) <= 300),
  dpo                  text check (length(dpo) <= 300),
  website_url          text check (website_url ~ '^https?://'),
  website_label        text check (length(website_label) <= 120),
  governing_law        text check (length(governing_law) <= 120),
  courts               text check (length(courts) <= 200),
  bot_info_url         text check (bot_info_url ~ '^https?://'),
  source_code_url      text check (source_code_url ~ '^https?://'),
  logo                 bytea check (octet_length(logo) <= 1048576),
  logo_type            text check (logo_type in ('image/png', 'image/jpeg', 'image/webp', 'image/svg+xml')),
  logo_width           int check (logo_width between 1 and 4000),
  logo_height          int check (logo_height between 1 and 4000),
  logo_alt             text check (length(logo_alt) <= 200),
  dpa_sub_processors   jsonb check (dpa_sub_processors is null or jsonb_typeof(dpa_sub_processors) = 'array'),
  dpa_other_recipients jsonb check (dpa_other_recipients is null or jsonb_typeof(dpa_other_recipients) = 'array'),
  dpa_measures         jsonb check (dpa_measures is null or jsonb_typeof(dpa_measures) = 'object'),
  dpa_revision         text check (dpa_revision ~ '^[0-9a-z-]{1,20}$'),
  updated_by           uuid references accounts (id) on delete set null,
  updated_at           timestamptz not null default now()
);
create table platform_legal_texts (
  key         text not null check (key in ('withdrawal')),
  language    text not null check (language ~ '^[a-z]{2}$'),
  title       text check (length(title) <= 200),
  stand       text check (length(stand) <= 120),
  blocks      jsonb not null check (jsonb_typeof(blocks) = 'array'),
  updated_by  uuid references accounts (id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (key, language)
);

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'academy_admin_core') then
    grant select, insert, update on platform_operator to academy_admin_core;
    grant select, insert, update, delete on platform_legal_texts to academy_admin_core;
  end if;
end $$;
