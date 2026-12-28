-- deploy: expand (a wider check, a new nullable column on each table; the code before this release writes neither)
-- ADR 0661: more picture generators. Organisations connect Google's Gemini image models ("Nano Banana") and Adobe
-- Firefly besides FLUX and GPT Image, each with its own key; FLUX, Gemini and Firefly keep the chosen model in `model`.
-- Firefly has no public price: what one picture costs the organisation under its Adobe contract is kept with the key.
-- The order the generators are tried in is the organisation's own (null: the
-- platform's default, platform_settings 'pictureOrder', set in the console).

alter table integration_settings drop constraint integration_settings_provider_check;
alter table integration_settings add constraint integration_settings_provider_check
  check (provider in ('heygen', 'synthesia', 'liveavatar', 'deepl', 'bfl', 'openai', 'gemini_image', 'firefly',
                      'pexels', 'pixabay', 'speech', 'embeddings', 'llm'));
alter table integration_settings add column picture_eur numeric(10, 4) check (picture_eur >= 0);

-- {photo: [...], drawing: [...]} (contracts PictureOrder); null follows the platform.
alter table tenants add column picture_order jsonb
  check (picture_order is null or jsonb_typeof(picture_order) = 'object');
grant update (picture_order) on tenants to academy_app;
comment on column tenants.picture_order is 'The order the organisation''s picture generators are tried in; null: the platform''s (ADR 0661).';
