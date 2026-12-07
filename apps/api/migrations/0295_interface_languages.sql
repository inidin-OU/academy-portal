
alter table users drop constraint users_locale_check;
alter table users add constraint users_locale_check
  check (locale in ('en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'ro', 'hu', 'bg', 'hr', 'cs', 'da', 'fi', 'el', 'lv', 'sk', 'sl', 'sv', 'et', 'lt'));

alter table accounts drop constraint accounts_locale_check;
alter table accounts add constraint accounts_locale_check
  check (locale in ('en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'ro', 'hu', 'bg', 'hr', 'cs', 'da', 'fi', 'el', 'lv', 'sk', 'sl', 'sv', 'et', 'lt'));

alter table webhook_subscriptions drop constraint webhook_subscriptions_locale_check;
alter table webhook_subscriptions add constraint webhook_subscriptions_locale_check
  check (locale in ('en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'ro', 'hu', 'bg', 'hr', 'cs', 'da', 'fi', 'el', 'lv', 'sk', 'sl', 'sv', 'et', 'lt'));

alter table commons_topics drop constraint commons_topics_language_check;
alter table commons_topics add constraint commons_topics_language_check
  check (language in ('en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'ro', 'hu', 'bg', 'hr', 'cs', 'da', 'fi', 'el', 'lv', 'sk', 'sl', 'sv', 'et', 'lt'));

alter table kit_topics drop constraint kit_topics_language_check;
alter table kit_topics add constraint kit_topics_language_check
  check (language in ('en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'ro', 'hu', 'bg', 'hr', 'cs', 'da', 'fi', 'el', 'lv', 'sk', 'sl', 'sv', 'et', 'lt'));

alter table kit_block_versions drop constraint kit_block_versions_language_check;
alter table kit_block_versions add constraint kit_block_versions_language_check
  check (language in ('en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'ro', 'hu', 'bg', 'hr', 'cs', 'da', 'fi', 'el', 'lv', 'sk', 'sl', 'sv', 'et', 'lt'));
